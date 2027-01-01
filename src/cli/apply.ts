import { realpathSync } from 'node:fs';
import path from 'node:path';
import { BRAND, type Brand } from '../core/brand.js';
import { ApplyError, PathSafetyError } from '../core/errors.js';
import type { Lock } from '../core/lock.js';
import { pathSafetyProblem } from '../core/path-safety.js';
import { quoted } from '../core/text.js';
import { type Applicable, type Change, changes, unreferencedBlobs } from './apply-changes.js';
import { removeEmptiedFolders } from './apply-folders.js';
import { type ApplyWords, checkedPaths, writeChanges } from './apply-transaction.js';
import { removeFile } from './atomic-files.js';
import { assertRealStateFolders, backupsFolder } from './backup.js';
import { pruneBackups } from './backup-prune.js';
import { baseFolder } from './blob-store.js';
import { confinedPath } from './project-files.js';
import { reasonOf } from './thrown.js';

const PLAN_WORDS: ApplyWords = {
  by: 'written by the plan',
  since: 'after the plan was made',
  retry: 'run again to plan',
};
const WRITES_WORDS: ApplyWords = {
  by: 'written by this run',
  since: 'after its new text was made',
  retry: 'run again',
};

/** What an apply did: whether it wrote anything, where its backup is, and cleanup problems worth reporting. */
export interface ApplyResult {
  readonly changed: boolean;
  /** The project-relative backup folder of this run, when it wrote anything. */
  readonly backup?: string;
  readonly warnings: readonly string[];
}

// Pruning runs after the last write, so the apply has succeeded; a failure here is a warning, never thrown.
function cleanup(folder: string, prune: () => string[], after = 'the lock was written'): string[] {
  try {
    return prune();
  } catch (error) {
    return [`${folder} could not be cleaned up after ${after}: ${reasonOf(error)}`];
  }
}

// A blob is removed when no lock entry references it; anything not named like a blob is left alone.
function pruneBlobs(rootReal: string, lock: Lock, brand: Brand): string[] {
  return unreferencedBlobs(rootReal, lock, brand).flatMap((relative) => {
    try {
      removeFile(confinedPath(rootReal, relative, 'the kit base folder'));
      return [];
    } catch (error) {
      return [`${relative} is no longer needed but could not be removed: ${String(error)}`];
    }
  });
}

// With nothing else to change, the blobs the lock no longer references still go, so an update that finds only them
// does what its check counted (#40).
function prunedAlone(rootReal: string, plan: Applicable, brand: Brand): ApplyResult {
  if (unreferencedBlobs(rootReal, plan.lock, brand).length === 0) return { changed: false, warnings: [] };
  return {
    changed: true,
    warnings: cleanup(baseFolder(brand), () => pruneBlobs(rootReal, plan.lock, brand)),
  };
}

function prunedBackups(rootReal: string, backup: string, brand: Brand): string[] {
  const run = path.posix.basename(backup);
  return cleanup(backupsFolder(brand), () => pruneBackups(rootReal, brand, run), 'the last write');
}

/**
 * Applies a plan all-or-nothing (#24). Every path it touches is backed up first under
 * `<state dir>/local/backup/<runId>/`; each write goes to a temp sibling renamed into place, and each move writes
 * its source's bytes and mode at its target before it deletes the source (ADR-0012); any failure restores each path
 * the run changed to its earlier content and type, unless it changed again since, and removes the folders the run
 * created; the lock is written last, or deleted last when the plan's is null.
 * Base blobs are written only when absent; once the lock is written, unreferenced blobs, all but the last 3 backups
 * this machine's kit made (`pruneBackups`) and the folders the run's deletes or the plan's `vacated` paths left empty
 * are removed; a plan that changes nothing else still removes the blobs the lock no longer references.
 */
export function applyPlan(root: string, plan: Applicable, brand: Brand = BRAND): ApplyResult {
  const rootReal = realpathSync.native(root);
  assertRealStateFolders(rootReal, brand);
  const listed = changes(rootReal, plan, brand);
  if (listed.length === 0) return prunedAlone(rootReal, plan, brand);
  const { backup, changes: written } = writeChanges(
    { rootReal, brand, words: PLAN_WORDS },
    listed,
    plan.expected,
  );
  const deleted = written.filter((change) => change.data === null).map((change) => change.relative);
  const warnings = [
    ...cleanup(baseFolder(brand), () => pruneBlobs(rootReal, plan.lock, brand)),
    ...prunedBackups(rootReal, backup, brand),
    ...removeEmptiedFolders(rootReal, [...deleted, ...(plan.vacated ?? [])], brand),
  ];
  return { changed: true, backup, warnings };
}

// The two refusals only a caller's mistake reaches, so neither blames the user's files or names the lock.
function assertWritable(relative: string, expected: ReadonlyMap<string, string | null>): void {
  const problem = pathSafetyProblem(relative);
  if (problem !== undefined) {
    throw new PathSafetyError({
      file: quoted(relative),
      location: WRITES_WORDS.by,
      problem: `is refused as a write target: it ${problem}`,
      hint: 'the kit writes only portable relative paths inside the project and outside .git',
    });
  }
  if (expected.has(relative)) return;
  throw new ApplyError({
    file: quoted(relative),
    location: '',
    problem: 'came without the hash of the text it was changed from, so the kit wrote nothing',
    hint: 'this is a mistake in the kit, not in your project; please report it',
  });
}

function listedWrites(
  rootReal: string,
  writes: ReadonlyMap<string, Buffer | string>,
  expected: ReadonlyMap<string, string | null>,
): Change[] {
  return [...writes].map(([relative, data]) => {
    assertWritable(relative, expected);
    return { relative, absolute: confinedPath(rootReal, relative, WRITES_WORDS.by), data };
  });
}

/** Refuses now what {@link applyWrites} would refuse before its backup, for a caller with a step of its own first. */
export function checkWrites(
  root: string,
  writes: ReadonlyMap<string, Buffer | string>,
  expected: ReadonlyMap<string, string>,
): void {
  checkedPaths(listedWrites(realpathSync.native(root), writes, expected), expected, WRITES_WORDS);
}

/**
 * Writes files all-or-nothing, as {@link applyPlan} does, but without a lock: it leaves the lock and the base blobs
 * alone, so it also works in a project never set up. `expected` gives the sha256 of the exact bytes each file held
 * when its new content was made, null for a new file; one that holds others, is gone or is there now, or has no entry,
 * refuses the whole run.
 */
export function applyWrites(
  root: string,
  writes: ReadonlyMap<string, Buffer | string>,
  expected: ReadonlyMap<string, string | null>,
  brand: Brand = BRAND,
): ApplyResult {
  if (writes.size === 0) return { changed: false, warnings: [] };
  const rootReal = realpathSync.native(root);
  assertRealStateFolders(rootReal, brand);
  const listed = listedWrites(rootReal, writes, expected);
  const { backup } = writeChanges({ rootReal, brand, words: WRITES_WORDS }, listed, expected);
  return { changed: true, backup, warnings: prunedBackups(rootReal, backup, brand) };
}
