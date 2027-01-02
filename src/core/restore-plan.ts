import { blockParts, emptyBlocks, parseBlocks } from './blocks-file.js';
import { planBlocks } from './blocks-plan.js';
import { BRAND, type Brand } from './brand.js';
import { UsageError } from './errors.js';
import { contentHash, exactHash } from './hash.js';
import { findEntry, parseDocument } from './json-entries.js';
import { entryKey, SCHEMA_KEY } from './json-keys.js';
import { planJson } from './json-plan.js';
import { type BlockEntry, type Lock, removalKey, serializeLock } from './lock.js';
import { SETTINGS_FILE } from './manifest-schema.js';
import { spokenForAgain } from './own-stop-plan.js';
import { assertSafePath } from './path-safety.js';
import { blobContents, type Plan, type PlanContext, scriptStateOf, withStateBlock } from './plan.js';
import {
  type PathOutcome,
  type PathState,
  type PlanOp,
  type Snapshot,
  unwritableReason,
} from './plan-types.js';
import {
  isRenderedBlock,
  isRenderedFile,
  isRenderedJson,
  type RenderedEntry,
  type RenderTree,
} from './render-tree.js';
import { sidecarPath } from './sidecar.js';
import { quoted, withoutBom } from './text.js';

/** One path being restored: what the kit renders there, what is there now, and the lock as it stands. */
interface Restoring {
  readonly path: string;
  readonly entries: readonly RenderedEntry[];
  readonly state: { readonly kind: 'file'; readonly content: string } | undefined;
  readonly snapshot: Snapshot;
  readonly tree: RenderTree;
  readonly lock: Lock;
  readonly brand: Brand;
}

const NOTHING = 'nothing the user deleted is left to restore here';

function refused(path: string, problem: string, hint: string): UsageError {
  return new UsageError({ file: '--restore', location: quoted(path), problem, hint });
}

function nothing(path: string): PathOutcome {
  return { ops: [{ kind: 'skip', path, reason: NOTHING }], removed: [] };
}

// --restore never overwrites what the user wrote in an owned file: they move or delete it first.
function refuseChanged(job: Restoring, current: string | undefined): void {
  const { path } = job;
  const base = job.lock.files.get(path)?.base ?? null;
  if (current !== undefined && current !== base) {
    throw refused(
      path,
      'is a kit file the user changed, which --restore never overwrites',
      `move or delete ${path} first, then run update --restore ${path} again`,
    );
  }
}

function restoredFile(job: Restoring): PathOutcome {
  const { path, state } = job;
  const entry = job.entries.find(isRenderedFile);
  if (entry === undefined) return nothing(path);
  const kitHash = contentHash(entry.content);
  const { module, strategy } = entry;
  const file = { module, strategy, base: kitHash };
  const current = state === undefined ? undefined : contentHash(state.content);
  if (current === kitHash) return { ...nothing(path), file };
  if (strategy === 'owned') refuseChanged(job, current);
  const reason = state === undefined ? 'restores the kit version' : 'rewrites it whole with the kit version';
  return { ops: [{ kind: 'create', path, reason }], removed: [], content: entry.content, file };
}

function restoredBlocks(job: Restoring, gone: (blockId: string) => boolean): PathOutcome {
  const { path, state, brand } = job;
  const file = state === undefined ? emptyBlocks(path) : parseBlocks(path, state.content, brand);
  const present = blockParts(file);
  const locked = job.lock.blocks.get(path) ?? new Map<string, BlockEntry>();
  const back = job.entries
    .filter(isRenderedBlock)
    .filter(({ blockId }) => !present.has(blockId) && (locked.has(blockId) || gone(blockId)));
  if (back.length === 0) return nothing(path);
  const ids = new Set(back.map(({ blockId }) => blockId));
  const lock = new Map([...locked].filter(([id]) => !ids.has(id)));
  const sidecar = job.snapshot.get(sidecarPath(path, brand));
  const outcome = planBlocks({
    path,
    entries: back,
    state,
    sidecar,
    lock,
    isRemoved: () => false,
    ownable: () => false,
    brand,
  });
  return { ...outcome, ops: outcome.ops.filter((op) => ids.has(op.entry ?? '')) };
}

// The kit entries the user deleted. `$schema` only serves the others, so it never comes back alone (ADR-0014).
function entriesBack(
  job: Restoring,
  owned: ReadonlyMap<string, string>,
  gone: (key: string) => boolean,
): Set<string> {
  const root = job.state === undefined ? undefined : parseDocument(job.path, withoutBom(job.state.content));
  const present = (key: string): boolean =>
    root !== undefined && findEntry(root, entryKey(key)) !== undefined;
  const restorable = (key: string): boolean => !present(key) && (owned.has(key) || gone(key));
  const back = new Set(job.entries.flatMap((entry) => entry.keys ?? []).filter(restorable));
  if (back.size > 0 && restorable(SCHEMA_KEY)) back.add(SCHEMA_KEY);
  return back;
}

function restoredJson(job: Restoring, gone: (key: string) => boolean): PathOutcome {
  const { path, state, brand } = job;
  const owned = job.lock.json.get(path) ?? new Map<string, string>();
  const back = entriesBack(job, owned, gone);
  if (back.size === 0) return nothing(path);
  const entries = job.entries
    .filter(isRenderedJson)
    .map((entry) => ({ ...entry, keys: entry.keys.filter((key) => back.has(key)) }));
  const outcome = planJson({
    path,
    entries: entries.filter((entry) => entry.keys.length > 0),
    state,
    sidecar: job.snapshot.get(sidecarPath(path, brand)),
    lock: new Map([...owned].filter(([key]) => !back.has(key))),
    isRemoved: (key) => gone(key) && !back.has(key),
    ownable: () => false,
    script: (script) => scriptStateOf(job.tree, script, job.snapshot.get(script)),
    brand,
  });
  // An entry left out, such as a hook whose script is not the kit's, keeps the lock entry it had.
  const json = new Map(outcome.json);
  for (const [key, base] of owned) if (!json.has(key) && back.has(key)) json.set(key, base);
  const told = (entry: string): boolean => back.has(entry) || entry === SCHEMA_KEY;
  const ops = outcome.ops.filter(
    (op) => told(op.entry ?? '') && !(op.entry === SCHEMA_KEY && op.kind === 'skip'),
  );
  return { ...outcome, ops, json };
}

function restored(job: Restoring): PathOutcome {
  const { path, entries, lock } = job;
  const removals = new Set(lock.removed.map(removalKey));
  switch (entries[0]?.strategy) {
    case 'blocks':
      return restoredBlocks(job, (blockId) => removals.has(removalKey({ path, blockId })));
    case 'json':
      return restoredJson(job, (key) => removals.has(removalKey({ path, key })));
    default:
      return restoredFile(job);
  }
}

function restoredKey({ kind, path, entry }: PlanOp): string | undefined {
  if (kind === 'create') return removalKey({ path });
  if (kind === 'insertBlock') return removalKey({ path, blockId: entry });
  return kind === 'mergeJson' ? removalKey({ path, key: entry }) : undefined;
}

function nextLock(job: Restoring, outcome: PathOutcome): Lock {
  const { path, lock } = job;
  const files = new Map(lock.files);
  const blocks = new Map(lock.blocks);
  const json = new Map(lock.json);
  if (outcome.file !== undefined) files.set(path, outcome.file);
  if (outcome.blocks !== undefined) blocks.set(path, outcome.blocks);
  if (outcome.json !== undefined) json.set(path, outcome.json);
  const back = new Set(outcome.ops.map(restoredKey));
  const removed = lock.removed.filter((removal) => !back.has(removalKey(removal)));
  return { ...lock, files, blocks, json, removed };
}

/** The project a restore reads: the rendered tree, the project as read, and the lock as it stands. */
export interface RestoreInput {
  readonly tree: RenderTree;
  readonly snapshot: Snapshot;
  readonly lock: Lock;
}

function restoringJob(path: string, { tree, snapshot, lock }: RestoreInput, brand: Brand): Restoring {
  assertSafePath(path, 'given to --restore');
  const full = withStateBlock(tree, brand);
  const entries = full.get(path);
  if (entries === undefined || entries.length === 0) {
    throw refused(
      path,
      'is no path the kit writes with this config',
      'name a file update writes, such as CLAUDE.md',
    );
  }
  const state: PathState | undefined = snapshot.get(path);
  if (state !== undefined && state.kind !== 'file') {
    throw refused(
      path,
      unwritableReason(state),
      `replace it with a regular file or delete it, then run update --restore ${path} again`,
    );
  }
  return { path, entries, state, snapshot, tree: full, lock, brand };
}

// The Stop hooks that `turn` took over are in no render, so what comes back of them is a line in the lock. The settings
// are written as they are then, since a restore without a write leaves the lock alone.
function withStopHooksBack(
  job: Restoring,
  outcome: PathOutcome,
  modules: readonly string[],
): { readonly outcome: PathOutcome; readonly lock: Lock } {
  const next = nextLock(job, outcome);
  if (job.path !== SETTINGS_FILE || job.state === undefined) return { outcome, lock: next };
  const { lock, ops } = spokenForAgain(next, { snapshot: job.snapshot, modules, brand: job.brand });
  if (ops.length === 0) return { outcome, lock };
  const others = outcome.ops.filter(({ reason }) => reason !== NOTHING);
  return { outcome: { content: job.state.content, ...outcome, ops: [...others, ...ops] }, lock };
}

/**
 * Plans `update --restore <path>`: the running kit's content goes back at that one path (ADR-0014).
 * In a blocks or JSON file only what the user deleted comes back; a doc is rewritten whole, edits included.
 * Throws UsageError, naming the fix, for a path it may not restore, such as a kit file the user changed.
 */
export function planRestore(path: string, input: RestoreInput, context: PlanContext): Plan {
  const brand = context.brand ?? BRAND;
  const job = restoringJob(path, input, brand);
  const { outcome, lock: next } = withStopHooksBack(job, restored(job), context.modules);
  const writes = new Map<string, string | null>(
    outcome.content === undefined ? [] : [[path, outcome.content]],
  );
  const expected = new Map(
    [...writes.keys()].map((written) => [
      written,
      job.state === undefined ? null : exactHash(job.state.content),
    ]),
  );
  return {
    ops: outcome.ops,
    writes,
    lock: next,
    lockText: serializeLock(next),
    blobs: blobContents(job.entries, next),
    expected,
  };
}
