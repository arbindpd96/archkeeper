import { BRAND, type Brand } from './brand.js';
import { planBlocks } from './blocks-plan.js';
import { caseClash, foldedPaths } from './case-clash.js';
import { PathSafetyError, RenderError } from './errors.js';
import { planFile } from './file-plan.js';
import { contentHash, exactHash } from './hash.js';
import { keepingRegisteredScripts } from './held-scripts.js';
import { planJson } from './json-plan.js';
import {
  type BlockEntry,
  blobHashes,
  emptyLock,
  type FileEntry,
  type KitId,
  type Lock,
  type Removal,
  serializeLock,
} from './lock.js';
import type { MergeContext, PathMerge } from './merge3/merge-step.js';
import { type AfterPlan, leftConflicts, waitingConflicts } from './merge3/open-conflicts.js';
import { rejectPath } from './merge3/reject-text.js';
import { assertSafePath } from './path-safety.js';
import { foldedPath } from './paths.js';
import type { Move, Ownable, PathOutcome, PathState, PlanOp, ScriptState, Snapshot } from './plan-types.js';
import type { RenderedEntry, RenderTree, Strategy } from './render-tree.js';
import { sidecarPath } from './sidecar.js';
import { compareText, quoted } from './text.js';
import type { Ignored } from './uninstall-ignore.js';

/** What a plan depends on besides the tree, the snapshot and the lock. */
export interface PlanContext {
  /** The running kit, recorded in the lock. */
  readonly kit: KitId;
  /** The selected modules in install order, recorded in the lock. */
  readonly modules: readonly string[];
  readonly brand?: Brand;
  /**
   * Whether the current kit's manifests could own a path, block or JSON entry the tree no longer renders, so the
   * plan may delete it (ADR-0014: the lock is untrusted). By default nothing outside the tree is deleted.
   */
  readonly ownable?: Ownable;
  /** Hook scripts the plan keeps, though the kit no longer writes them, since a registration may still run them. */
  readonly held?: ReadonlyMap<string, string>;
  /** The files the project holds that a kit `.gitignore` block names: a block that ignores one stays (#41). */
  readonly ignored?: Ignored;
  /**
   * The catalog's create-only targets (`catalogCreateOnly`): one the tree no longer renders stays, whatever strategy
   * the untrusted lock records for it (ADR-0014).
   */
  readonly createOnly?: (path: string) => boolean;
  /** What `update` merges with where the user and the kit both changed a file or block (ADR-0014). */
  readonly merge?: MergeContext;
}

/** A reviewable install plan (#21): the operations, the bytes they write, and the lock to write last. */
export interface Plan {
  readonly ops: readonly PlanOp[];
  /** The new content of each path the plan writes, sidecars included; null deletes the path. */
  readonly writes: ReadonlyMap<string, string | null>;
  /** Files moved byte for byte from a legacy name to the current one (ADR-0012); none from `planInstall`. */
  readonly moves: readonly Move[];
  readonly lock: Lock;
  readonly lockText: string;
  /** The LF content of every base and pending blob the new lock references and this run can provide, by hash. */
  readonly blobs: ReadonlyMap<string, string>;
  /**
   * What each path in `writes`, and the lock once the caller that read it adds it, held when planned: the sha256
   * of its exact bytes, or null when it was absent. The apply refuses to write when a path no longer matches, so
   * an edit made after planning is never overwritten.
   */
  readonly expected: ReadonlyMap<string, string | null>;
  /** Each hook script the plan keeps, though the kit no longer writes it, with the `HELD_REASONS` text of why. */
  readonly held?: ReadonlyMap<string, string>;
  /** The files that wait for the user to resolve a conflict, as `openConflicts` lists them; only where it merges. */
  readonly conflicts?: readonly string[];
  /** Those of `conflicts` that git left, which the kit's resolve skill does not handle. */
  readonly gitConflicts?: readonly string[];
  /** The files `leftConflicts` lists, if any, without those that `openConflicts` lists too, so each is named once. */
  readonly leftConflicts?: readonly string[];
}

/** What a path held as planned, for a plan's `expected`: the sha256 of a file's exact bytes, its kind, or null. */
export function stateHash(state: PathState | undefined): string | null {
  if (state === undefined) return null;
  return state.kind === 'file' ? exactHash(state.content) : state.kind;
}

/** The kit's own `.gitattributes` block, which marks the base blobs as binary and generated (ADR-0014). */
export const STATE_BLOCK = 'base-blobs';
/** The file that holds {@link STATE_BLOCK}. */
export const GITATTRIBUTES_FILE = '.gitattributes';

function stateBlock(brand: Brand): RenderedEntry {
  const content = `${brand.stateDir}/base/** binary linguist-generated\n`;
  return { strategy: 'blocks', module: brand.binName, blockId: STATE_BLOCK, content };
}

/** The tree plus the kit's own `.gitattributes` block; a module may not write that file another way or that block. */
export function withStateBlock(tree: RenderTree, brand: Brand = BRAND): RenderTree {
  const existing = tree.get(GITATTRIBUTES_FILE) ?? [];
  const clash = existing.find((entry) => entry.strategy !== 'blocks' || entry.blockId === STATE_BLOCK);
  if (clash !== undefined) {
    throw new RenderError({
      file: GITATTRIBUTES_FILE,
      location: '',
      problem: `gets ${clash.blockId === STATE_BLOCK ? `block "${STATE_BLOCK}"` : `a ${clash.strategy} file`} from ${clash.module}, which the kit keeps for itself`,
      hint: `write ${GITATTRIBUTES_FILE} as a blocks file with another block id`,
    });
  }
  const files = new Map(tree).set(GITATTRIBUTES_FILE, [...existing, stateBlock(brand)]);
  return new Map([...files].sort(([left], [right]) => compareText(left, right)));
}

function lockPaths(lock: Lock): string[] {
  return [...lock.files.keys(), ...lock.blocks.keys(), ...lock.json.keys()];
}

/** Every path a plan reads: the tree's and the locks' paths, each with its sidecar and `.rej` file, in sorted order. */
export function snapshotPaths(tree: RenderTree, locks: readonly Lock[], brand: Brand = BRAND): string[] {
  const paths = new Set([...withStateBlock(tree, brand).keys(), ...locks.flatMap(lockPaths)]);
  return [...paths].sort(compareText).flatMap((path) => [path, sidecarPath(path, brand), rejectPath(path)]);
}

function removalKey(path: string, blockId = '', key = ''): string {
  return JSON.stringify([path, blockId, key]);
}

interface Planning {
  readonly tree: RenderTree;
  readonly snapshot: Snapshot;
  readonly lock: Lock;
  readonly brand: Brand;
  readonly ownable: Ownable;
  readonly held: ReadonlyMap<string, string>;
  readonly ignored: Ignored;
  readonly createOnly: (path: string) => boolean;
  readonly removed: ReadonlySet<string>;
  readonly merge: (path: string) => PathMerge | undefined;
  /** What a hook script holds once the plan is applied, known once the owned files are planned. */
  readonly script: (path: string) => ScriptState;
  /** Each rendered path by its folded form, to find lock paths that name the same file on macOS and Windows. */
  readonly folded: ReadonlyMap<string, string>;
}

/**
 * Refuses a path a plan would write or delete that fails path safety, and a lock entry inside the state folder: the
 * lock is untrusted, so none may name the kit's own state, such as the lock or a blob (ADR-0014).
 */
export function assertPlannable(path: string, rendered: boolean, brand: Brand): void {
  assertSafePath(path, rendered ? 'rendered by the kit' : 'listed in the lock');
  const state = foldedPath(brand.stateDir);
  const folded = foldedPath(path);
  if (rendered || (folded !== state && !folded.startsWith(`${state}/`))) return;
  throw new PathSafetyError({
    file: quoted(path),
    location: 'listed in the lock',
    problem: `is refused: it is inside ${brand.stateDir}, which only the kit manages`,
    hint: 'restore lock.json from git; no lock entry names the kit state folder',
  });
}

function strategyOf({ tree, lock }: Planning, path: string): Strategy {
  return (
    tree.get(path)?.[0]?.strategy ??
    lock.files.get(path)?.strategy ??
    (lock.blocks.has(path) ? 'blocks' : 'json')
  );
}

function planPath(input: Planning, path: string): PathOutcome {
  const { tree, snapshot, lock, brand, ownable, removed } = input;
  assertPlannable(path, tree.has(path), brand);
  const clash = caseClash(path, input.folded, lock);
  if (clash !== undefined) return clash;
  const entries = tree.get(path) ?? [];
  const strategy = strategyOf(input, path);
  const state = snapshot.get(path);
  const sidecar = snapshot.get(sidecarPath(path, brand));
  if (strategy === 'blocks') {
    const isRemoved = (blockId: string): boolean => removed.has(removalKey(path, blockId));
    return planBlocks({
      path,
      entries,
      state,
      sidecar,
      lock: lock.blocks.get(path),
      isRemoved,
      ownable,
      ignored: input.ignored,
      merge: input.merge(path),
      brand,
    });
  }
  if (strategy === 'json') {
    const isRemoved = (key: string): boolean => removed.has(removalKey(path, '', key));
    const json = { path, entries, state, sidecar, lock: lock.json.get(path), isRemoved, ownable, brand };
    return planJson({ ...json, script: input.script });
  }
  const job = { path, entry: entries[0], state, sidecar, lock: lock.files.get(path), brand };
  const kept = { held: input.held.get(path), createOnly: input.createOnly(path), merge: input.merge(path) };
  return planFile({ ...job, removed: removed.has(removalKey(path)), ownable: ownable(path), ...kept });
}

function nextState(state: PathState | undefined, outcome: PathOutcome | undefined): PathState | undefined {
  const content = outcome?.content;
  if (content === undefined) return state;
  return content === null ? undefined : { kind: 'file', content };
}

// The lock is untrusted, so a base it names never vouches for a script: only the kit's own bytes on disk do.
function scriptState(input: Planning, path: string, outcome: PathOutcome | undefined): ScriptState {
  const next = nextState(input.snapshot.get(path), outcome);
  if (next === undefined) return 'missing';
  const kit = input.tree.get(path)?.[0]?.content;
  if (next.kind !== 'file' || kit === undefined) return 'other';
  return contentHash(next.content) === contentHash(kit) ? 'kit' : 'other';
}

// JSON files go last: a hook is registered only when its script holds the kit's content once the plan is applied.
function planPaths(input: Planning, paths: readonly string[]): [string, PathOutcome][] {
  const files = paths.filter((path) => strategyOf(input, path) !== 'json');
  const planned = new Map(files.map((path) => [path, planPath(input, path)]));
  const script = (path: string): ScriptState => scriptState(input, path, planned.get(path));
  for (const path of paths) {
    if (!planned.has(path)) planned.set(path, planPath({ ...input, script }, path));
  }
  return paths.map((path) => [path, planned.get(path) ?? { ops: [], removed: [] }]);
}

function uniqueRemovals(removals: readonly Removal[]): Removal[] {
  const seen = new Map(
    removals.map((removal) => [removalKey(removal.path, removal.blockId, removal.key), removal]),
  );
  return [...seen.values()];
}

function blobContents(tree: RenderTree, lock: Lock): Map<string, string> {
  const kit = new Map<string, string>();
  for (const entries of tree.values()) {
    for (const { strategy, content } of entries) {
      if (strategy === 'owned' || strategy === 'blocks') kit.set(contentHash(content), content);
    }
  }
  const referenced = [...blobHashes(lock)];
  return new Map(referenced.flatMap((hash) => (kit.has(hash) ? [[hash, kit.get(hash) ?? '']] : [])));
}

function assemble(
  outcomes: readonly [string, PathOutcome][],
  previous: Lock,
  context: PlanContext,
  brand: Brand,
): Omit<Plan, 'moves' | 'blobs' | 'expected'> {
  const writes = new Map<string, string | null>();
  const files = new Map<string, FileEntry>();
  const blocks = new Map<string, ReadonlyMap<string, BlockEntry>>();
  const json = new Map<string, ReadonlyMap<string, string>>();
  const removed = [...previous.removed];
  for (const [path, outcome] of outcomes) {
    if (outcome.content !== undefined) writes.set(path, outcome.content);
    if (outcome.sidecar !== undefined) writes.set(sidecarPath(path, brand), outcome.sidecar);
    if (outcome.reject !== undefined) writes.set(rejectPath(path), outcome.reject);
    if (outcome.file !== undefined) files.set(path, outcome.file);
    if (outcome.blocks !== undefined && outcome.blocks.size > 0) blocks.set(path, outcome.blocks);
    if (outcome.json !== undefined && outcome.json.size > 0) json.set(path, outcome.json);
    removed.push(...outcome.removed);
  }
  const lock: Lock = {
    ...emptyLock(context.kit, context.modules),
    files,
    blocks,
    json,
    removed: uniqueRemovals(removed),
  };
  return { ops: outcomes.flatMap(([, outcome]) => outcome.ops), writes, lock, lockText: serializeLock(lock) };
}

function pathMerge({ merge, kit }: PlanContext, snapshot: Snapshot): Planning['merge'] {
  if (merge === undefined) return () => undefined;
  return (path) => ({ ...merge, path, kitVersion: kit.version, reject: snapshot.get(rejectPath(path)) });
}

function conflictsAfter(
  plan: Omit<AfterPlan, 'bases'>,
  merge: MergeContext | undefined,
): Pick<Plan, 'conflicts' | 'gitConflicts' | 'leftConflicts'> {
  const after = { ...plan, bases: merge?.bases ?? new Map<string, string>() };
  const waiting = waitingConflicts(after);
  const left = leftConflicts(after).filter((file) => !waiting.conflicts.includes(file));
  return {
    ...(merge === undefined ? {} : waiting),
    ...(left.length === 0 ? {} : { leftConflicts: left }),
  };
}

/**
 * Plans an install without any IO (#21, ADR-0014): turns the rendered tree, a snapshot of the project and the lock
 * into ordered operations, each with a reason, plus the bytes to write and the lock to write last. Every path,
 * including each one the untrusted lock names, passes the path-safety checks. Planning against the state the
 * previous apply left yields only `skip` operations, so a second run writes nothing.
 */
export function planInstall(
  tree: RenderTree,
  snapshot: Snapshot,
  lock: Lock | undefined,
  context: PlanContext,
): Plan {
  const brand = context.brand ?? BRAND;
  const full = withStateBlock(tree, brand);
  const previous = lock ?? emptyLock(context.kit);
  const removed = new Set(
    previous.removed.map((removal) => removalKey(removal.path, removal.blockId, removal.key)),
  );
  const input: Planning = {
    tree: full,
    snapshot,
    lock: previous,
    brand,
    ownable: context.ownable ?? (() => false),
    held: context.held ?? new Map(),
    ignored: context.ignored ?? new Map(),
    createOnly: context.createOnly ?? (() => false),
    merge: pathMerge(context, snapshot),
    script: () => 'other',
    removed,
    folded: foldedPaths(full.keys()),
  };
  const paths = [...new Set([...full.keys(), ...lockPaths(previous)])].sort(compareText);
  const plan = assemble(planPaths(input, paths), previous, context, brand);
  const expected = new Map([...plan.writes.keys()].map((path) => [path, stateHash(snapshot.get(path))]));
  const held = context.held === undefined ? {} : { held: context.held };
  const after = { tree: full, snapshot, writes: plan.writes, lock: plan.lock, brand };
  const conflicts = conflictsAfter(after, context.merge);
  return { ...plan, moves: [], blobs: blobContents(full, plan.lock), expected, ...held, ...conflicts };
}

/**
 * Plans an install, then plans it again without deleting a hook script that the settings the first plan leaves may
 * still run (`keepingRegisteredScripts`), each kept with why: what init and update plan with their `Ownable`.
 */
export function planKeepingRegistered(
  tree: RenderTree,
  snapshot: Snapshot,
  lock: Lock | undefined,
  context: PlanContext,
): Plan {
  const first = planInstall(tree, snapshot, lock, context);
  if (context.ownable === undefined) return first;
  const held = keepingRegisteredScripts(first, snapshot, context.brand ?? BRAND);
  return held.size === 0 ? first : planInstall(tree, snapshot, lock, { ...context, held });
}
