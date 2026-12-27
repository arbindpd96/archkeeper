import { readdirSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { BRAND, type Brand } from '../core/brand.js';
import { ApplyError, ArchkeeperError, PathSafetyError } from '../core/errors.js';
import type { Lock } from '../core/lock.js';
import { compareText, quoted } from '../core/text.js';
import { type Applicable, type Change, changes, movedChanges, unreferencedBlobs } from './apply-changes.js';
import { removeEmptiedFolders } from './apply-folders.js';
import { ensureFolder, removeFile, removeFolders, writeAtomically } from './atomic-files.js';
import {
  assertRealStateFolders,
  backUp,
  type Backup,
  backupsFolder,
  currentPaths,
  restore,
  type SavedPath,
} from './backup.js';
import { baseFolder } from './blob-store.js';
import { confinedPath, lstatOrUndefined, readFileBytes } from './project-files.js';

/** What an apply did: whether it wrote anything, where its backup is, and cleanup problems worth reporting. */
export interface ApplyResult {
  readonly changed: boolean;
  /** The project-relative backup folder of this run, when it wrote anything. */
  readonly backup?: string;
  readonly warnings: readonly string[];
}

const KEPT_BACKUPS = 3;
const RUN_ID = /^\d{8}T\d{9}Z-[0-9a-f]{8}$/;

function refuseUnwritable(paths: readonly SavedPath[]): void {
  const blocked = paths.find(({ saved }) => saved.type === 'symlink' || saved.type === 'other');
  if (blocked === undefined) return;
  const what = blocked.saved.type === 'symlink' ? 'a symlink' : 'not a regular file';
  throw new PathSafetyError({
    file: quoted(blocked.relative),
    location: 'written by the plan',
    problem: `is now ${what}, which the kit never writes through or deletes`,
    hint: 'it changed after the plan was made; run again to plan with what is there now',
  });
}

// A path edited between planning and applying, say while init waits for a yes, would lose that edit.
function refuseChanged(paths: readonly SavedPath[], expected: ReadonlyMap<string, string | null>): void {
  const changed = paths.find(({ relative, saved }) => {
    if (!expected.has(relative)) return false;
    return expected.get(relative) !== (saved.type === 'file' ? saved.blob : null);
  });
  if (changed === undefined) return;
  throw new ApplyError({
    file: changed.relative,
    location: '',
    problem: 'changed after the plan was made, so the kit wrote nothing',
    hint: 'run again to plan against the file as it is now',
  });
}

// The caller confines `absolute` again just before this write, so a folder on its way swapped for a symlink during
// the run is refused; a swap between that check and the write needs a hostile local process, outside the threat model.
function applyChange(
  absolute: string,
  change: Change,
  saved: SavedPath | undefined,
  created: string[],
): void {
  if (change.data === null) {
    removeFile(absolute);
    return;
  }
  ensureFolder(path.dirname(absolute), created);
  const mode = change.mode ?? (saved?.saved.type === 'file' ? saved.saved.mode : undefined);
  writeAtomically(absolute, change.data, mode);
}

// A path that was absent before the run is removed only while it holds exactly what the run wrote there, so a
// folder swapped to another place in the project never makes the rollback delete a file it did not write.
function stillAsWritten(absolute: string, change: Change | undefined): boolean {
  if (lstatOrUndefined(absolute) === undefined) return true;
  const written = change?.data;
  if (written === null || written === undefined) return false;
  return readFileBytes(absolute)?.equals(Buffer.from(written)) === true;
}

function restoreConfined(rootReal: string, saved: SavedPath, change: Change | undefined): void {
  const absolute = confinedPath(rootReal, saved.relative, 'restored by the rollback');
  if (saved.saved.type === 'absent' && !stillAsWritten(absolute, change)) {
    throw new Error('it changed after the run wrote it, so it was left as it is');
  }
  restore({ ...saved, absolute });
}

function stillConfined(rootReal: string, folder: string): boolean {
  try {
    confinedPath(
      rootReal,
      path.relative(rootReal, folder).split(path.sep).join('/'),
      'removed by the rollback',
    );
    return true;
  } catch {
    return false;
  }
}

// Only the paths the run reached, the failing one included: a file someone saves meanwhile elsewhere is theirs.
// Each path and created folder is confined again, so a folder swapped for a symlink mid-run is never written,
// unlinked or removed through.
function rollBack(
  rootReal: string,
  reached: readonly SavedPath[],
  changes: readonly Change[],
  created: readonly string[],
): string[] {
  const failed: string[] = [];
  for (const [index, saved] of [...reached.entries()].reverse()) {
    try {
      restoreConfined(rootReal, saved, changes[index]);
    } catch (error) {
      failed.push(`${saved.relative} (${reasonOf(error)})`);
    }
  }
  const inside = created.filter((folder) => stillConfined(rootReal, folder));
  const moved = created
    .filter((folder) => !inside.includes(folder))
    .map((folder) => `${path.relative(rootReal, folder)} (moved during the run; left as it is)`);
  return [...failed, ...moved, ...removeFolders(inside)];
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// Nothing outside the kit's local folder is written until the backup is complete.
function beforeChanges<Result>(brand: Brand, step: () => Result): Result {
  try {
    return step();
  } catch (error) {
    if (error instanceof ArchkeeperError) throw error;
    throw new ApplyError({
      file: backupsFolder(brand),
      location: '',
      problem: `could not hold a backup (${reasonOf(error)}); nothing in the project was changed`,
      hint: 'fix the cause, such as permissions or free disk space, and run again',
    });
  }
}

function failure(
  error: unknown,
  change: Change | undefined,
  backup: Backup,
  unrestored: readonly string[],
): ApplyError {
  const restored =
    unrestored.length === 0
      ? 'every file it touched was restored'
      : `these could not be restored: ${unrestored.join(', ')}`;
  return new ApplyError({
    file: change?.relative ?? backup.folder,
    location: '',
    problem: `could not be changed (${reasonOf(error)}); ${restored}`,
    hint: `fix the cause and run again; the files as they were are in ${backup.folder}`,
  });
}

function folderEntries(absolute: string): string[] {
  return lstatOrUndefined(absolute)?.isDirectory() === true ? readdirSync(absolute) : [];
}

// Pruning runs after the lock is written, so the apply has succeeded; a failure here is a warning, never thrown.
function cleanup(folder: string, prune: () => string[]): string[] {
  try {
    return prune();
  } catch (error) {
    return [`${folder} could not be cleaned up after the lock was written: ${reasonOf(error)}`];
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

// Runs are named by UTC time to the millisecond, so they sort by age; this run's own backup is never pruned, and only
// runs named before it count, so run folders a cloned repository dates in the future never push out the real ones.
function pruneBackups(rootReal: string, brand: Brand, current: string): string[] {
  const folder = confinedPath(rootReal, backupsFolder(brand), 'the kit backup folder');
  const older = folderEntries(folder)
    .filter((name) => RUN_ID.test(name) && compareText(name, current) < 0)
    .sort(compareText);
  return older.slice(0, Math.max(0, older.length - (KEPT_BACKUPS - 1))).flatMap((name) => {
    const run = path.join(folder, name);
    if (lstatOrUndefined(run)?.isDirectory() !== true) return [];
    try {
      rmSync(run, { recursive: true });
      return [];
    } catch (error) {
      return [`${backupsFolder(brand)}/${name} is an old backup that could not be removed: ${String(error)}`];
    }
  });
}

/**
 * Applies a plan all-or-nothing (#24). Every path it touches is backed up first under
 * `<state dir>/local/backup/<runId>/`; each write goes to a temp sibling renamed into place, and each move writes
 * its source's bytes and mode at its target before it deletes the source (ADR-0012); any failure restores each path
 * the run reached to its earlier content and type and removes the folders the run created; the lock is written
 * last, or deleted last when the plan's is null.
 * Base blobs are written only when absent; once the lock is written, unreferenced blobs, all but the last 3 backups
 * and the folders the run's deletes or the plan's `vacated` paths left empty are removed; a plan that changes nothing
 * else still removes the blobs the lock no longer references.
 */
export function applyPlan(root: string, plan: Applicable, brand: Brand = BRAND): ApplyResult {
  const rootReal = realpathSync.native(root);
  assertRealStateFolders(rootReal, brand);
  const listed = changes(rootReal, plan, brand);
  if (listed.length === 0) return prunedAlone(rootReal, plan, brand);
  const current = currentPaths(listed);
  refuseUnwritable(current);
  refuseChanged(current, plan.expected);
  const planned = movedChanges(listed, current);
  const backup = beforeChanges(brand, () => backUp(rootReal, current, brand));
  const created: string[] = [];
  let reached = 0;
  let failing = 0;
  try {
    for (const [index, change] of planned.entries()) {
      failing = index;
      const absolute = confinedPath(rootReal, change.relative, 'written by the plan');
      reached = index + 1;
      applyChange(absolute, change, backup.paths[index], created);
    }
  } catch (error) {
    const unrestored = rollBack(rootReal, backup.paths.slice(0, reached), planned, created);
    throw failure(error, planned[failing], backup, unrestored);
  }
  const run = path.posix.basename(backup.folder);
  const deleted = planned.filter((change) => change.data === null).map((change) => change.relative);
  const warnings = [
    ...cleanup(baseFolder(brand), () => pruneBlobs(rootReal, plan.lock, brand)),
    ...cleanup(backupsFolder(brand), () => pruneBackups(rootReal, brand, run)),
    ...removeEmptiedFolders(rootReal, [...deleted, ...(plan.vacated ?? [])], brand),
  ];
  return { changed: true, backup: backup.folder, warnings };
}
