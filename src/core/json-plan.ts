import { parseTree } from 'jsonc-parser';
import type { Brand } from './brand.js';
import { MergeError, RenderError } from './errors.js';
import { contentHash } from './hash.js';
import {
  containerProblem,
  editDocument,
  entryHash,
  entryValue,
  findEntry,
  type FoundEntry,
  parseDocument,
  removeEntry,
} from './json-entries.js';
import { entryKey, offerKeys, SCHEMA_KEY } from './json-keys.js';
import { holdsCommentAt } from './json-comments.js';
import { isEmptyObject, withoutEmptied } from './json-emptied.js';
import { AMBIGUOUS, COMMENTED, decideEntry, type Step } from './json-step.js';
import { lineAndColumn } from './json.js';
import type { Removal } from './lock.js';
import { SETTINGS_FILE } from './manifest-schema.js';
import type { OpKind, Ownable, PathOutcome, PathState, PlanOp, ScriptState } from './plan-types.js';
import { UNOWNABLE } from './plan-types.js';
import type { RenderedEntry } from './render-tree.js';
import { sidecarAction, sidecarPath } from './sidecar.js';
import { BYTE_ORDER_MARK } from './text.js';

/** The `$schema` the json strategy sets in a settings file that has none (reference §1.8). */
export const SETTINGS_SCHEMA = 'https://json.schemastore.org/claude-code-settings.json';

const SCHEMAS: Readonly<Record<string, string>> = { [SETTINGS_FILE]: SETTINGS_SCHEMA };
const NEW_DOCUMENT = '{}\n';

/** Everything the planner knows about one co-owned JSON path. */
export interface JsonJob {
  readonly path: string;
  readonly entries: readonly RenderedEntry[];
  readonly state: PathState | undefined;
  readonly sidecar: PathState | undefined;
  /** The lock's ownedKeys for the path: each owned key with the hash of the entry the kit wrote. */
  readonly lock: ReadonlyMap<string, string> | undefined;
  readonly isRemoved: (key: string) => boolean;
  readonly ownable: Ownable;
  /** What the hook script at a path holds once the plan is applied; only the kit's script is registered. */
  readonly script: (path: string) => ScriptState;
  readonly brand: Brand;
}

interface KitEntry {
  readonly key: string;
  readonly value: unknown;
  readonly hash: string;
}

interface Merge {
  readonly job: JsonJob;
  readonly owned: Map<string, string>;
  readonly ops: PlanOp[];
  readonly removed: Removal[];
  text: string;
  edited: boolean;
}

function moduleEntries(path: string, entry: RenderedEntry): (KitEntry & { offset: number })[] {
  const root = parseTree(entry.content);
  return (entry.keys ?? []).map((key) => {
    const found = root === undefined ? undefined : findEntry(root, entryKey(key));
    if (found === undefined) {
      throw new RenderError({
        file: path,
        location: key,
        problem: `is a key of ${entry.module} with no entry in its rendered JSON`,
        hint: 'this is a kit bug; report it with the module id',
      });
    }
    const { node } = found;
    return { key, value: entryValue(entry.content, node), hash: entryHash(node), offset: node.offset };
  });
}

// Entries go in the order each module renders them, after `$schema`, so a new file reads like the render.
function kitEntries(job: JsonJob): KitEntry[] {
  const entries = job.entries.flatMap((entry) =>
    moduleEntries(job.path, entry).sort((left, right) => left.offset - right.offset),
  );
  const schema = SCHEMAS[job.path];
  if (schema === undefined || entries.length === 0) return entries;
  return [{ key: SCHEMA_KEY, value: schema, hash: contentHash(JSON.stringify(schema)) }, ...entries];
}

function record(merge: Merge, kind: OpKind, key: string, reason: string): void {
  merge.ops.push({ kind, path: merge.job.path, entry: key, reason });
}

// Only an entry the kit may add needs its container: a removed or owned key, or a hook the kit will not register,
// is never added, so a value there that is not a list or an object stays the user's business.
function mayAdd(job: JsonJob, key: string): boolean {
  if (job.isRemoved(key) || job.lock?.has(key) === true) return false;
  const target = entryKey(key);
  return target.match !== 'hook' || job.script(target.id) === 'kit';
}

// Checked on the user's text before any edit, so the line and column point into the file as the user sees it.
function refuseBadContainers(job: JsonJob, text: string, kit: readonly KitEntry[]): void {
  const root = parseDocument(job.path, text);
  for (const { key } of kit.filter((entry) => mayAdd(job, entry.key))) {
    const blocked = containerProblem(root, entryKey(key));
    if (blocked === undefined) continue;
    throw new MergeError({
      file: job.path,
      location: lineAndColumn(text, blocked.location),
      problem: `${blocked.problem}, so the kit cannot add ${key}`,
      hint: 'fix the value there and run again; the kit wrote nothing',
    });
  }
}

function lookup(merge: Merge, key: string): FoundEntry | undefined {
  return findEntry(parseDocument(merge.job.path, merge.text), entryKey(key), merge.job.lock?.get(key));
}

function edit(merge: Merge, key: string, value: unknown): void {
  const target = entryKey(key);
  const entry = lookup(merge, key);
  const at = entry?.path ?? [...target.container, target.match === 'property' ? target.id : -1];
  // An offer's entry goes first too, since after the last one jsonc-parser lays that one out anew.
  const isFirst = key === SCHEMA_KEY || offerKeys(merge.job.brand).includes(key);
  merge.text = editDocument(merge.text, at, value, entry === undefined && isFirst);
  merge.edited = true;
}

// Every comment beside the entry stays (#41's comment rule), and an entry holding one stays whole.
function removed(merge: Merge, key: string, entry: FoundEntry): boolean {
  const left = removeEntry(merge.text, entry, entryKey(key));
  if (left !== undefined) [merge.text, merge.edited] = [left, true];
  return left !== undefined;
}

function unregister(merge: Merge, key: string, base: string): void {
  const entry = lookup(merge, key);
  if (entry === undefined) {
    merge.owned.delete(key);
    merge.removed.push({ path: merge.job.path, key });
    const reason = 'the user deleted the kit entry; recorded in removed[] so it is never added back';
    record(merge, 'respectRemoval', key, reason);
    return;
  }
  if (entryHash(entry.node) !== base) {
    record(merge, 'skip', key, 'its script is gone, but the user changed the registration; kept');
    return;
  }
  if (!removed(merge, key, entry)) {
    record(merge, 'skip', key, 'its script is gone, but the registration holds a comment; kept');
    return;
  }
  merge.owned.delete(key);
  record(merge, 'delete', key, 'its script is gone, so the kit removes the registration it wrote');
}

// A hook runs its script, so the kit registers one only where the script holds exactly the kit's content, and
// takes back a registration it wrote once the user deletes the script, so no tool call runs a missing file.
function unregisteredHook(merge: Merge, key: string): boolean {
  const target = entryKey(key);
  if (target.match !== 'hook') return false;
  const script = merge.job.script(target.id);
  if (script === 'kit') return false;
  const base = merge.job.lock?.get(key);
  if (base === undefined) {
    const why = script === 'missing' ? 'is missing' : 'is not the kit version';
    record(merge, 'skip', key, `its script ${why}, so the kit does not register it`);
  } else if (script === 'missing') {
    unregister(merge, key, base);
  } else {
    const reason = 'its script is not the kit version, so the registration the kit wrote is left as it is';
    record(merge, 'skip', key, reason);
  }
  return true;
}

// Several groups that run a kit bundle, none as the kit wrote it, leave none that is surely the kit's to adopt; a
// comment the user put inside an entry would go with the entry the kit writes over it.
function stepOf(merge: Merge, entry: KitEntry): Step {
  const current = lookup(merge, entry.key);
  if (current?.ambiguous === true) return { kind: 'skip', reason: AMBIGUOUS };
  const hash = current === undefined ? undefined : entryHash(current.node);
  const step = decideEntry(entry.hash, merge.job.lock?.get(entry.key), hash);
  const commented = step.write === true && current !== undefined && holdsCommentAt(merge.text, current.node);
  return commented ? { kind: 'skip', reason: COMMENTED } : step;
}

function mergeEntry(merge: Merge, entry: KitEntry): void {
  const { key } = entry;
  const { job, owned } = merge;
  if (job.isRemoved(key)) {
    // Only an owned key left beside the removal, as a rebuilt lock can hold, still changes the lock.
    const disowned = owned.delete(key);
    const reason = 'the user deleted it earlier; the kit never adds it back';
    record(merge, disowned ? 'respectRemoval' : 'skip', key, reason);
    return;
  }
  if (unregisteredHook(merge, key)) return;
  const step = stepOf(merge, entry);
  if (step.write === true) edit(merge, key, entry.value);
  if (step.own === true) owned.set(key, entry.hash);
  if (step.removal === true) {
    owned.delete(key);
    merge.removed.push({ path: job.path, key });
  }
  record(merge, step.kind, key, step.reason);
}

function dropEntry(merge: Merge, key: string, base: string): void {
  const { job, owned } = merge;
  if (!job.ownable(job.path, key)) {
    record(merge, 'skip', key, UNOWNABLE);
    return;
  }
  const entry = lookup(merge, key);
  if (entry !== undefined && entryHash(entry.node) !== base) {
    record(merge, 'skip', key, 'the kit no longer writes it, but the user changed it; kept');
    return;
  }
  if (entry !== undefined && !removed(merge, key, entry)) {
    record(merge, 'skip', key, 'the kit no longer writes it, but it holds a comment; kept');
    return;
  }
  owned.delete(key);
  const reason = entry === undefined ? 'already gone' : 'unchanged since the kit wrote it, so it is removed';
  record(merge, 'delete', key, `the kit no longer writes it; ${reason}`);
}

function dropUnrendered(merge: Merge, kit: readonly KitEntry[]): void {
  const rendered = new Set(kit.map((entry) => entry.key));
  for (const [key, base] of merge.job.lock ?? []) {
    if (!rendered.has(key)) dropEntry(merge, key, base);
  }
}

// `$schema` serves the kit's entries, so the kit adds it only where it owns another entry; its op still leads.
function mergeSchema(merge: Merge, schema: KitEntry): void {
  const others = merge.ops.splice(0);
  const owns = [...merge.owned.keys()].some((key) => key !== SCHEMA_KEY);
  if (owns || merge.job.lock?.has(SCHEMA_KEY) === true) mergeEntry(merge, schema);
  else record(merge, 'skip', SCHEMA_KEY, 'the kit owns no other entry in this file, so it adds no $schema');
  merge.ops.push(...others);
}

function unwritable(job: JsonJob, kit: readonly KitEntry[], what: string): PathOutcome {
  const merge: Merge = { job, owned: new Map(), ops: [], removed: [], text: NEW_DOCUMENT, edited: false };
  for (const entry of kit.filter((candidate) => !job.isRemoved(candidate.key))) {
    edit(merge, entry.key, entry.value);
  }
  const kept = { removed: [], ...(job.lock === undefined ? {} : { json: job.lock }) };
  if (!merge.edited) return { ops: [], ...kept };
  const why = `is ${what}, which the kit never writes through`;
  const action = sidecarAction(job.sidecar, merge.text, () => false);
  const sidecar = sidecarPath(job.path, job.brand);
  if (action === 'write') {
    return {
      ops: [{ kind: 'sidecar', path: job.path, reason: `${why}; its entries go to ${sidecar}` }],
      sidecar: merge.text,
      ...kept,
    };
  }
  // The lock records no pending version of a JSON entry, so the kit cannot tell its own earlier sidecar from one
  // the user edited; it keeps any sidecar that differs and says how to get the current entries.
  const reason =
    action === 'same'
      ? `${sidecar} already holds the kit entries`
      : `${sidecar} differs from the current kit entries, and the kit cannot tell whether the user edited it, so it is left alone; delete it to get the current entries`;
  return { ops: [{ kind: 'skip', path: job.path, reason: `${why}; ${reason}` }], ...kept };
}

// A container the run's removals emptied goes, as uninstall's do, and so does the file once nothing but an empty
// object is left, so uninstall later finds no empty list or file of the kit's (#41).
function settled(merge: Merge, original: string, bom: string): PathOutcome {
  const kept = { ops: merge.ops, removed: merge.removed, json: merge.owned };
  if (!merge.edited) return kept;
  const text = withoutEmptied(merge.job.path, merge.text, parseDocument(merge.job.path, original));
  if (!isEmptyObject(text)) return { ...kept, content: bom + text };
  const reason = 'the kit took out every entry it wrote, and nothing else is left in it, so it goes';
  return { ...kept, ops: [...merge.ops, { kind: 'delete', path: merge.job.path, reason }], content: null };
}

/**
 * Plans a co-owned JSON file (#22, ADR-0014) through jsonc-parser `modify`, keeping comments and formatting.
 * Entries are owned by key: a key the kit never wrote but the user has stays the user's; a kit entry the user
 * changed is kept and reported as diverged; one the user deleted goes to `removed[]`. User entries are never
 * changed or reordered, `$schema` is set only where absent and the kit owns another entry, a container or file the
 * run's removals empty goes, and malformed JSON throws MergeError before any write.
 */
export function planJson(job: JsonJob): PathOutcome {
  const kit = kitEntries(job);
  const { state } = job;
  if (state !== undefined && state.kind !== 'file') {
    return unwritable(job, kit, state.kind === 'symlink' ? 'a symlink' : 'not a regular text file');
  }
  const content = state === undefined ? NEW_DOCUMENT : state.content;
  const bom = content.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK : '';
  const text = content.slice(bom.length);
  refuseBadContainers(job, text, kit);
  const merge: Merge = { job, owned: new Map(job.lock), ops: [], removed: [], text, edited: false };
  const schema = kit.find((entry) => entry.key === SCHEMA_KEY);
  for (const entry of kit.filter((candidate) => candidate !== schema)) mergeEntry(merge, entry);
  dropUnrendered(merge, kit);
  if (schema !== undefined) mergeSchema(merge, schema);
  return settled(merge, text, bom);
}
