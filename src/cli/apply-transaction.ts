import path from 'node:path';
import type { Brand } from '../core/brand.js';
import { ApplyError, ArchkeeperError, PathSafetyError } from '../core/errors.js';
import { quoted } from '../core/text.js';
import { type Change, movedChanges } from './apply-changes.js';
import { ensureFolder, removeFile, removeFolders, writeAtomically } from './atomic-files.js';
import {
  backUp,
  type Backup,
  backupsFolder,
  currentPaths,
  held,
  restore,
  type Saved,
  type SavedPath,
} from './backup.js';
import { confinedPath } from './project-files.js';

/** How an apply's refusals name where its writes come from, since only some come from a plan. */
export interface ApplyWords {
  readonly by: string;
  readonly since: string;
  readonly retry: string;
}

/** The project an apply writes in, and the words it refuses with. */
export interface ApplyTarget {
  readonly rootReal: string;
  readonly brand: Brand;
  readonly words: ApplyWords;
}

/** What an apply wrote, and the project-relative folder of the backup it took first. */
export interface Written {
  readonly backup: string;
  readonly changes: readonly Change[];
}

/** The message of anything thrown. */
export function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function refuseUnwritable(paths: readonly SavedPath[], { by, since, retry }: ApplyWords): void {
  const blocked = paths.find(({ saved }) => saved.type === 'symlink' || saved.type === 'other');
  if (blocked === undefined) return;
  const what = blocked.saved.type === 'symlink' ? 'a symlink' : 'not a regular file';
  throw new PathSafetyError({
    file: quoted(blocked.relative),
    location: by,
    problem: `is now ${what}, which the kit never writes through or deletes`,
    hint: `it changed ${since}; ${retry} with what is there now`,
  });
}

// A path edited between planning and applying, say while init waits for a yes, would lose that edit.
function refuseChanged(
  paths: readonly SavedPath[],
  expected: ReadonlyMap<string, string | null>,
  { since, retry }: ApplyWords,
): void {
  const changed = paths.find(({ relative, saved }) => {
    if (!expected.has(relative)) return false;
    return expected.get(relative) !== (saved.type === 'file' ? saved.blob : null);
  });
  if (changed === undefined) return;
  throw new ApplyError({
    file: changed.relative,
    location: '',
    problem: `changed ${since}, so the kit wrote nothing`,
    hint: `${retry} against the file as it is now`,
  });
}

/** What the listed paths hold now; one that is no regular file or differs from its `expected` hash throws. */
export function checkedPaths(
  listed: readonly Change[],
  expected: ReadonlyMap<string, string | null>,
  words: ApplyWords,
): SavedPath[] {
  const current = currentPaths(listed);
  refuseUnwritable(current, words);
  refuseChanged(current, expected, words);
  return current;
}

function sameContent(left: Saved, right: Saved): boolean {
  if (left.type !== right.type) return false;
  return left.type !== 'file' || right.type !== 'file' || left.blob === right.blob;
}

function holdsResult(now: Saved, { data }: Change): boolean {
  if (data === null) return now.type === 'absent';
  return now.type === 'file' && now.bytes.equals(Buffer.from(data));
}

// An editor may save a file while the run writes others. A path that already holds the run's result has nothing to
// lose: two paths can name one file through a linked folder.
function refuseSavedMeanwhile(absolute: string, change: Change, { saved }: SavedPath): void {
  const now = held(absolute);
  if (sameContent(now, saved) || holdsResult(now, change)) return;
  throw new Error('it changed while the run was writing, so it was left as it is');
}

// The caller confines `absolute` again just before this write, so a folder on its way swapped for a symlink during
// the run is refused; a swap between that check and the write needs a hostile local process, outside the threat model.
function applyChange(absolute: string, change: Change, { saved }: SavedPath, created: string[]): void {
  if (change.data === null) {
    removeFile(absolute);
    return;
  }
  ensureFolder(path.dirname(absolute), created);
  writeAtomically(absolute, change.data, change.mode ?? (saved.type === 'file' ? saved.mode : undefined));
}

// Leaves a path the failed write never touched, and one that no longer holds what the run left there: an edit saved
// since, or another file that a folder swapped inside the project points at.
function restoreConfined(rootReal: string, saved: SavedPath, change: Change): void {
  const absolute = confinedPath(rootReal, saved.relative, 'restored by the rollback');
  const now = held(absolute);
  if (sameContent(now, saved.saved)) return;
  if (!holdsResult(now, change)) {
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

interface Step {
  readonly change: Change;
  readonly saved: SavedPath;
}

// Only the paths the run reached, the failing one included: a file someone saves meanwhile elsewhere is theirs.
// Each path and created folder is confined again, so a folder swapped for a symlink mid-run is never written,
// unlinked or removed through.
function rollBack(rootReal: string, reached: readonly Step[], created: readonly string[]): string[] {
  const failed: string[] = [];
  for (const { change, saved } of [...reached].reverse()) {
    try {
      restoreConfined(rootReal, saved, change);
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

function failure(error: unknown, file: string, backup: Backup, unrestored: readonly string[]): ApplyError {
  const restored =
    unrestored.length === 0
      ? 'every file it touched was restored'
      : `these could not be restored: ${unrestored.join(', ')}`;
  return new ApplyError({
    file,
    location: '',
    problem: `could not be changed (${reasonOf(error)}); ${restored}`,
    hint: `fix the cause and run again; the files as they were are in ${backup.folder}`,
  });
}

/**
 * What every apply shares, all or nothing (#24): refuses a path that is no regular file or that differs from its
 * `expected` hash, backs every path up, then makes the changes in order. Each file is read again just before its
 * change, and one that no longer holds what was backed up stops the run. A failure puts back each path the run
 * changed, but for one that changed again since, which it names.
 */
export function writeChanges(
  { rootReal, brand, words }: ApplyTarget,
  listed: readonly Change[],
  expected: ReadonlyMap<string, string | null>,
): Written {
  const current = checkedPaths(listed, expected, words);
  const changes = movedChanges(listed, current);
  const backup = beforeChanges(brand, () => backUp(rootReal, current, brand));
  const reached: Step[] = [];
  const created: string[] = [];
  for (const [index, saved] of backup.paths.entries()) {
    const change = changes[index];
    if (change === undefined) continue;
    try {
      const absolute = confinedPath(rootReal, change.relative, words.by);
      refuseSavedMeanwhile(absolute, change, saved);
      reached.push({ change, saved });
      applyChange(absolute, change, saved, created);
    } catch (error) {
      throw failure(error, change.relative, backup, rollBack(rootReal, reached, created));
    }
  }
  return { backup: backup.folder, changes };
}
