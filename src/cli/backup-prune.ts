import { readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import type { Brand } from '../core/brand.js';
import { compareText } from '../core/text.js';
import { backupsFolder, PRIVATE_FILE } from './backup.js';
import { confinedPath, lstatOrUndefined } from './project-files.js';

const KEPT_BACKUPS = 3;
/** The form of a run's ID, as `runId` makes it. */
export const RUN_ID = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(\d{3})Z-[0-9a-f]{8}$/;
const MADE_WITHIN_MS = 60_000;

/** The time a run's name gives, `<yyyymmdd>T<hhmmssmmm>Z-<hex>` in UTC, or NaN for another name. */
export function namedTime(name: string): number {
  const parts = RUN_ID.exec(name)?.slice(1).map(Number);
  if (parts === undefined) return Number.NaN;
  const [year = 0, month = 1, day = 0, hours = 0, minutes = 0, seconds = 0, millis = 0] = parts;
  return Date.UTC(year, month - 1, day, hours, minutes, seconds, millis);
}

/**
 * Whether this machine's kit wrote the file at `absolute` for the run `id` (see `runId`), such as a backup's
 * manifest: a regular file with the private mode the kit sets, written within a minute of the time the ID gives.
 * Git stamps a file it checks out with the checkout time and a mode from the umask, so one a repository brings fails,
 * unless its ID is within a minute of the checkout and the mode cannot tell: on Windows, which has no such modes, or
 * under a umask of 077, where git's files are private too.
 */
export function madeHere(absolute: string, id: string): boolean {
  const stats = lstatOrUndefined(absolute);
  if (stats?.isFile() !== true) return false;
  if (process.platform !== 'win32' && (stats.mode & 0o777) !== PRIVATE_FILE) return false;
  return Math.abs(stats.mtimeMs - namedTime(id)) <= MADE_WITHIN_MS;
}

function folderEntries(absolute: string): string[] {
  return lstatOrUndefined(absolute)?.isDirectory() === true ? readdirSync(absolute) : [];
}

/**
 * Removes all but the last runs under `<state dir>/local/backup/` that this machine's kit made before `current`,
 * keeping two besides it: runs are named by UTC time to the millisecond, so they sort by age. A run folder a
 * cloned repository brings is left alone and never counts, so it does not push out the user's real backups; on
 * Windows, or under a umask of 077, one named within a minute of its checkout still counts. Returns a warning for each run it could not remove.
 */
export function pruneBackups(rootReal: string, brand: Brand, current: string): string[] {
  const folder = confinedPath(rootReal, backupsFolder(brand), 'the kit backup folder');
  const older = folderEntries(folder)
    .filter(
      (name) => compareText(name, current) < 0 && madeHere(path.join(folder, name, 'manifest.json'), name),
    )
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
