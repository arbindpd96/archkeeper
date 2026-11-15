import { readdirSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { BRAND, type Brand } from '../core/brand.js';
import { ApplyError, ArchkeeperError, PathSafetyError } from '../core/errors.js';
import { HASH } from '../core/hash.js';
import { blobHashes, type Lock, lockFilePath, sameLock } from '../core/lock.js';
import type { Plan } from '../core/plan.js';
import { compareText, quoted } from '../core/text.js';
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
import { baseFolder, compressed } from './blob-store.js';
import { confinedPath, lstatOrUndefined, readConfined, readFileBytes } from './project-files.js';

/** What an apply did: whether it wrote anything, where its backup is, and cleanup problems worth reporting. */
export interface ApplyResult {
  readonly changed: boolean;
  /** The project-relative backup folder of this run, when it wrote anything. */
  readonly backup?: string;
  readonly warnings: readonly string[];
}

interface Change {
  readonly relative: string;
  readonly absolute: string;
  /** The bytes to write, or null to delete the file. */
  readonly data: Buffer | string | null;
}

const KEPT_BACKUPS = 3;
const RUN_ID = /^\d{8}T\d{9}Z-[0-9a-f]{8}$/;

// Blobs first and the lock last, so an interrupted run leaves the previous lock and the next run plans again.
function changes(rootReal: string, plan: Plan, brand: Brand): Change[] {
  const confined = (relative: string): string => confinedPath(rootReal, relative, 'written by the plan');
  const blobs = [...plan.blobs].flatMap(([hash, content]) => {
    const relative = `${baseFolder(brand)}/${hash}`;
    const absolute = confined(relative);
    return lstatOrUndefined(absolute) === undefined
      ? [{ relative, absolute, data: compressed(content) }]
      : [];
  });
  const writes = [...plan.writes].map(([relative, data]) => ({
    relative,
    absolute: confined(relative),
    data,
  }));
  const lock = lockFilePath(brand);
  const lockPath = confined(lock);
  const current = readConfined(rootReal, lock, 'the kit lock');
  const lockChange =
    current?.kind === 'file' && sameLock(current.content, plan.lockText)
      ? []
      : [{ relative: lock, absolute: lockPath, data: plan.lockText }];
  return [...blobs, ...writes, ...lockChange];
}

/**
 * The project paths applying `plan` writes, in the order it writes them: each missing base blob, each file of the
 * plan, then the lock when its text changes. Empty when the apply would write nothing.
 */
export function plannedWrites(rootReal: string, plan: Plan, brand: Brand = BRAND): string[] {
  return changes(rootReal, plan, brand).map((change) => change.relative);
}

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
  writeAtomically(absolute, change.data, saved?.saved.type === 'file' ? saved.saved.mode : undefined);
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
  const folder = confinedPath(rootReal, baseFolder(brand), 'the kit base folder');
  const referenced = blobHashes(lock);
  return folderEntries(folder)
    .filter((name) => HASH.test(name) && !referenced.has(name))
    .flatMap((name) => {
      try {
        removeFile(path.join(folder, name));
        return [];
      } catch (error) {
        return [
          `${baseFolder(brand)}/${name} is no longer needed but could not be removed: ${String(error)}`,
        ];
      }
    });
}

// Runs are named by UTC time to the millisecond, so they sort by age; this run's own backup is never pruned.
function pruneBackups(rootReal: string, brand: Brand, current: string): string[] {
  const folder = confinedPath(rootReal, backupsFolder(brand), 'the kit backup folder');
  const older = folderEntries(folder)
    .filter((name) => RUN_ID.test(name) && name !== current)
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
 * `<state dir>/local/backup/<runId>/`; each write goes to a temp sibling renamed into place; any failure restores
 * each path the run reached to its earlier content and type and removes the folders the run created; the lock is
 * written last.
 * Base blobs are written only when absent, and unreferenced ones and all but the last 3 backups are removed.
 */
export function applyPlan(root: string, plan: Plan, brand: Brand = BRAND): ApplyResult {
  const rootReal = realpathSync.native(root);
  assertRealStateFolders(rootReal, brand);
  const planned = changes(rootReal, plan, brand);
  if (planned.length === 0) return { changed: false, warnings: [] };
  const current = currentPaths(planned);
  refuseUnwritable(current);
  refuseChanged(current, plan.expected);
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
  const warnings = [
    ...cleanup(baseFolder(brand), () => pruneBlobs(rootReal, plan.lock, brand)),
    ...cleanup(backupsFolder(brand), () => pruneBackups(rootReal, brand, run)),
  ];
  return { changed: true, backup: backup.folder, warnings };
}
