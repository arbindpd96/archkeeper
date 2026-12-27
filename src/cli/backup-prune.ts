import { readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import type { Brand } from '../core/brand.js';
import { compareText } from '../core/text.js';
import { backupsFolder } from './backup.js';
import { confinedPath, lstatOrUndefined } from './project-files.js';

const KEPT_BACKUPS = 3;
const RUN_ID = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(\d{3})Z-[0-9a-f]{8}$/;
const MADE_WITHIN_MS = 60_000;

// The time a run's name gives, `<yyyymmdd>T<hhmmssmmm>Z-<hex>` in UTC, or NaN for another name.
function namedTime(name: string): number {
  const parts = RUN_ID.exec(name)?.slice(1).map(Number);
  if (parts === undefined) return Number.NaN;
  const [year = 0, month = 1, day = 0, hours = 0, minutes = 0, seconds = 0, millis = 0] = parts;
  return Date.UTC(year, month - 1, day, hours, minutes, seconds, millis);
}

// A run folder this machine's kit made holds a manifest written within a minute of the time its name gives; git
// stamps a file it checks out with the checkout time, so a run folder a repository brings, named in the past or the
// future, fails this check: it never counts toward the kept runs and is never pruned.
function madeHere(folder: string, name: string): boolean {
  const manifest = lstatOrUndefined(path.join(folder, name, 'manifest.json'));
  if (manifest?.isFile() !== true) return false;
  return Math.abs(manifest.mtimeMs - namedTime(name)) <= MADE_WITHIN_MS;
}

function folderEntries(absolute: string): string[] {
  return lstatOrUndefined(absolute)?.isDirectory() === true ? readdirSync(absolute) : [];
}

/**
 * Removes all but the last runs under `<state dir>/local/backup/` that this machine's kit made before `current`,
 * keeping two besides it: runs are named by UTC time to the millisecond, so they sort by age, and a run folder a
 * cloned repository brings, whatever its name, is left alone and never counts, so it cannot push out the user's real
 * backups. Returns a warning for each run it could not remove.
 */
export function pruneBackups(rootReal: string, brand: Brand, current: string): string[] {
  const folder = confinedPath(rootReal, backupsFolder(brand), 'the kit backup folder');
  const older = folderEntries(folder)
    .filter((name) => compareText(name, current) < 0 && madeHere(folder, name))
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
