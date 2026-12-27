import { blockParts, emptyBlocks, parseBlocks } from './blocks-file.js';
import { planBlocks } from './blocks-plan.js';
import { BRAND, type Brand } from './brand.js';
import { UsageError } from './errors.js';
import { contentHash, exactHash } from './hash.js';
import { findEntry, parseDocument } from './json-entries.js';
import { entryKey, SCHEMA_KEY } from './json-keys.js';
import { planJson } from './json-plan.js';
import { blobHashes, type BlockEntry, type Lock, type Removal, serializeLock } from './lock.js';
import { assertSafePath } from './path-safety.js';
import { type Plan, type PlanContext, withStateBlock } from './plan.js';
import type { PathOutcome, PathState, ScriptState, Snapshot } from './plan-types.js';
import type { RenderedEntry, RenderTree } from './render-tree.js';
import { sidecarPath } from './sidecar.js';
import { BYTE_ORDER_MARK, quoted } from './text.js';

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

function removalKey(path: string, blockId = '', key = ''): string {
  return JSON.stringify([path, blockId, key]);
}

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
  const [entry] = job.entries;
  if (entry === undefined) return nothing(path);
  const kitHash = contentHash(entry.content);
  const strategy = entry.strategy === 'create-only' ? 'create-only' : 'owned';
  const file = { module: entry.module, strategy, base: kitHash } as const;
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
  const back = job.entries.filter(
    ({ blockId = '' }) => !present.has(blockId) && (locked.has(blockId) || gone(blockId)),
  );
  if (back.length === 0) return nothing(path);
  const ids = new Set(back.map(({ blockId = '' }) => blockId));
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

// Only the kit's own script is registered (ADR-0014), as planning decides it, from the bytes on disk.
function scriptOf(job: Restoring): (path: string) => ScriptState {
  return (script) => {
    const state = job.snapshot.get(script);
    const kit = job.tree.get(script)?.[0]?.content;
    if (state === undefined) return 'missing';
    if (state.kind !== 'file' || kit === undefined) return 'other';
    return contentHash(state.content) === contentHash(kit) ? 'kit' : 'other';
  };
}

// The kit entries missing while the lock owns them or `removed[]` lists them; `$schema`, which serves the entries,
// comes back beside them, never alone (ADR-0014's `--restore`).
function entriesBack(
  job: Restoring,
  owned: ReadonlyMap<string, string>,
  gone: (key: string) => boolean,
): Set<string> {
  const content = job.state?.content;
  const text = content?.startsWith(BYTE_ORDER_MARK) === true ? content.slice(1) : content;
  const root = text === undefined ? undefined : parseDocument(job.path, text);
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
  const entries = job.entries.map((entry) => ({
    ...entry,
    keys: (entry.keys ?? []).filter((key) => back.has(key)),
  }));
  const outcome = planJson({
    path,
    entries: entries.filter((entry) => entry.keys.length > 0),
    state,
    sidecar: job.snapshot.get(sidecarPath(path, brand)),
    lock: new Map([...owned].filter(([key]) => !back.has(key))),
    isRemoved: (key) => gone(key) && !back.has(key),
    ownable: () => false,
    script: scriptOf(job),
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

function restoredItems(path: string, outcome: PathOutcome): Set<string> {
  return new Set(
    outcome.ops
      .filter((op) => op.kind === 'create' || op.kind === 'insertBlock' || op.kind === 'mergeJson')
      .map((op) =>
        op.kind === 'insertBlock'
          ? removalKey(path, op.entry)
          : op.kind === 'mergeJson'
            ? removalKey(path, '', op.entry)
            : removalKey(path),
      ),
  );
}

function nextLock(job: Restoring, outcome: PathOutcome): Lock {
  const { path, lock } = job;
  const files = new Map(lock.files);
  const blocks = new Map(lock.blocks);
  const json = new Map(lock.json);
  if (outcome.file !== undefined) files.set(path, outcome.file);
  if (outcome.blocks !== undefined) blocks.set(path, outcome.blocks);
  if (outcome.json !== undefined) json.set(path, outcome.json);
  const restored = restoredItems(path, outcome);
  const removed = lock.removed.filter((r: Removal) => !restored.has(removalKey(r.path, r.blockId, r.key)));
  return { ...lock, files, blocks, json, removed };
}

function blobsOf(job: Restoring, lock: Lock): Map<string, string> {
  const wanted = blobHashes(lock);
  const kit = job.entries.filter((entry) => entry.strategy === 'owned' || entry.strategy === 'blocks');
  return new Map(
    kit
      .map((entry) => [contentHash(entry.content), entry.content] as const)
      .filter(([hash]) => wanted.has(hash)),
  );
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
    const what = state.kind === 'symlink' ? 'a symlink' : 'not a regular text file';
    throw refused(
      path,
      `is ${what}, which the kit never writes through`,
      `replace it with a regular file or delete it, then run update --restore ${path} again`,
    );
  }
  return { path, entries, state, snapshot, tree: full, lock, brand };
}

/**
 * Plans `update --restore <path>` (#40, ADR-0014): the running kit's content goes back at that one path, which the
 * apply backs up first, and the lock keeps every other entry, its kit and its modules. An owned file or create-only
 * doc is rewritten whole; in a blocks or JSON file only the blocks and entries the user deleted (listed in
 * `removed[]`, or missing while the lock records them) go back, a hook only while its script is the kit's; what
 * comes back leaves `removed[]`. An owned file the user changed, a symlink, an unsafe path and a path the config
 * does not render throw UsageError naming the fix.
 */
export function planRestore(path: string, input: RestoreInput, context: PlanContext): Plan {
  const brand = context.brand ?? BRAND;
  const job = restoringJob(path, input, brand);
  const { lock } = input;
  const removals = new Set(lock.removed.map((r) => removalKey(r.path, r.blockId, r.key)));
  const strategy = job.entries[0]?.strategy;
  const outcome =
    strategy === 'blocks'
      ? restoredBlocks(job, (id) => removals.has(removalKey(path, id)))
      : strategy === 'json'
        ? restoredJson(job, (key) => removals.has(removalKey(path, '', key)))
        : restoredFile(job);
  const next = nextLock(job, outcome);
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
    moves: [],
    lock: next,
    lockText: serializeLock(next),
    blobs: blobsOf(job, next),
    expected,
  };
}
