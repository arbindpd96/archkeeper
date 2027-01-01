import { readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { BRAND, type Brand } from '../core/brand.js';
import { LockError } from '../core/errors.js';
import { exactHash, HASH } from '../core/hash.js';
import { blobHashes, type KitId, type Lock, lockFilePath, type LockRead, readLock } from '../core/lock.js';
import { rebuildLock } from '../core/lock-rebuild.js';
import { waitingConflicts } from '../core/merge3/open-conflicts.js';
import { planKeepingRegistered } from '../core/ownable.js';
import { type Plan, snapshotPaths, withStateBlock } from '../core/plan.js';
import type { Ownable } from '../core/plan-types.js';
import type { RenderTree } from '../core/render-tree.js';
import { withRenamedRemovals } from '../core/slash-skills.js';
import { type ApplyResult, applyPlan } from './apply.js';
import { assertRealStateFolders } from './backup.js';
import { baseFolder, readBlob } from './blob-store.js';
import { withoutLinkedCopies } from './kit-tree.js';
import {
  confinedPath,
  lstatOrUndefined,
  readConfined,
  readFileBytes,
  readSnapshot,
} from './project-files.js';

/** What an install depends on besides the project and the rendered tree. */
export interface InstallOptions {
  readonly kit: KitId;
  readonly modules: readonly string[];
  readonly brand?: Brand;
  readonly ownable?: Ownable;
}

/** A plan made against a project, and what applying it did. */
export interface InstallResult {
  readonly plan: Plan;
  readonly applied: ApplyResult;
}

/** The lock as read from a project: its readable content, and the sha256 of its exact text. */
export interface ProjectLock {
  readonly read: LockRead | undefined;
  /** The sha256 of the exact lock text read, or null when there was none. */
  readonly hash: string | null;
}

/** Reads the lock at `<state dir>/lock.json`, refusing one that is not a regular text file (ADR-0014). */
export function readProjectLock(rootReal: string, kit: KitId, brand: Brand): ProjectLock {
  const relative = lockFilePath(brand);
  const state = readConfined(rootReal, relative, 'the kit lock');
  if (state === undefined) return { read: undefined, hash: null };
  if (state.kind !== 'file') {
    throw new LockError({
      file: relative,
      location: '',
      problem: 'is not a regular text file, so the kit does not read it',
      hint: 'replace it with the lock.json from git',
    });
  }
  return { read: readLock(state.content, kit, brand), hash: exactHash(state.content) };
}

// Blobs are committed and untrusted: a file counts as known kit content only once it decompresses, within the
// size cap, to content that hashes to its name (ADR-0014), so a planted empty file vouches for nothing.
function validBlob(folder: string, name: string, brand: Brand): string | undefined {
  const absolute = path.join(folder, name);
  const bytes = lstatOrUndefined(absolute)?.isFile() === true ? readFileBytes(absolute) : undefined;
  if (bytes === undefined) return undefined;
  try {
    return readBlob(name, bytes, brand);
  } catch (error) {
    if (error instanceof LockError) return undefined;
    throw error;
  }
}

function blobFolder(rootReal: string, brand: Brand): string | undefined {
  const folder = confinedPath(rootReal, baseFolder(brand), 'the kit base folder');
  return lstatOrUndefined(folder)?.isDirectory() === true ? folder : undefined;
}

/**
 * The content, by name, of each blob the lock names that decompresses to content hashing to its name. A commit can
 * plant any number of others in `<state dir>/base/`, and none of those is read.
 */
export function baseTexts(rootReal: string, brand: Brand, lock: Lock | undefined): Map<string, string> {
  const folder = blobFolder(rootReal, brand);
  if (folder === undefined || lock === undefined) return new Map();
  return new Map(
    [...blobHashes(lock)].flatMap((name) => {
      const text = validBlob(folder, name, brand);
      return text === undefined ? [] : [[name, text] as const];
    }),
  );
}

/**
 * The name of every blob that vouches for kit content, named by a lock or not, which only the rebuild of a conflicted
 * lock needs. It reads one blob at a time and keeps none.
 */
export function blobNames(rootReal: string, brand: Brand): Set<string> {
  const folder = blobFolder(rootReal, brand);
  if (folder === undefined) return new Set();
  const names = readdirSync(folder).filter((name) => HASH.test(name));
  return new Set(names.filter((name) => validBlob(folder, name, brand) !== undefined));
}

/**
 * The project's lock as the last apply left it, or undefined when there is none; for a lock a git merge left with
 * conflict markers, its first readable side. Throws as planning does for a lock the kit cannot read.
 */
export function previousLock(root: string, kit: KitId, brand: Brand = BRAND): Lock | undefined {
  const { read } = readProjectLock(realpathSync.native(root), kit, brand);
  if (read === undefined) return undefined;
  return read.conflicted ? read.sides[0] : read.lock;
}

/**
 * Plans an install against the project at `root` without writing anything: reads the lock (rebuilding one that
 * a git merge left with conflict markers), takes a snapshot of every path the plan needs, and plans (#21), keeping
 * each hook script a kept registration still runs. The plan's `expected` also records the lock as read, so an
 * apply refuses a lock that changed since, such as one a newer kit wrote meanwhile (ADR-0014: a downgrade cannot
 * rewrite a newer install), and its `conflicts` those an earlier update left open, since an install merges nothing.
 */
export function planProject(root: string, tree: RenderTree, options: InstallOptions): Plan {
  const brand = options.brand ?? BRAND;
  const rootReal = realpathSync.native(root);
  assertRealStateFolders(rootReal, brand);
  const { read, hash } = readProjectLock(rootReal, options.kit, brand);
  const sides: readonly Lock[] = read === undefined ? [] : read.conflicted ? read.sides : [read.lock];
  const snapshot = readSnapshot(rootReal, snapshotPaths(tree, sides, brand));
  const found =
    read?.conflicted === true
      ? rebuildLock(read.sides, snapshot, blobNames(rootReal, brand), brand)
      : read?.lock;
  const lock = withRenamedRemovals(found, (file) => snapshot.get(file) !== undefined);
  const plan = planKeepingRegistered(tree, snapshot, withoutLinkedCopies(rootReal, tree, lock), {
    kit: options.kit,
    modules: options.modules,
    brand,
    ...(options.ownable === undefined ? {} : { ownable: options.ownable }),
  });
  const { writes, lock: next } = plan;
  const after = { snapshot, writes, lock: next, bases: baseTexts(rootReal, brand, lock), brand };
  const open = waitingConflicts({ ...after, tree: withStateBlock(tree, brand) });
  return { ...plan, ...open, expected: new Map(plan.expected).set(lockFilePath(brand), hash) };
}

/**
 * Applies a plan of the project at `root` transactionally (#21–#24): the given one, such as the plan init showed
 * before asking, or a new one. The apply refuses a plan that is stale, because a path or the lock changed since.
 */
export function install(
  root: string,
  tree: RenderTree,
  options: InstallOptions,
  plan: Plan = planProject(root, tree, options),
): InstallResult {
  return { plan, applied: applyPlan(root, plan, options.brand ?? BRAND) };
}
