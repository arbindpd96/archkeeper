import { randomBytes } from 'node:crypto';
import { readdirSync, readlinkSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { Brand } from '../core/brand.js';
import { ApplyError, PathSafetyError } from '../core/errors.js';
import { exactHash } from '../core/hash.js';
import { MEMORY_FILE_BYTES } from '../core/memory-frontmatter.js';
import { foldedPath } from '../core/paths.js';
import type { PathState } from '../core/plan-types.js';
import { compareText, quoted, toLf } from '../core/text.js';
import { ensureFolder, writeAtomically } from './atomic-files.js';
import { baseFolder, compressed } from './blob-store.js';
import { confinedPath, lstatOrUndefined, readConfined, readFileBytes } from './project-files.js';
import { codeOf } from './thrown.js';

/** What a path held before an apply touched it: a file with its bytes and mode, a symlink, or nothing. */
export type Saved =
  | { readonly type: 'file'; readonly blob: string; readonly mode: number; readonly bytes: Buffer }
  | { readonly type: 'symlink'; readonly target: string }
  | { readonly type: 'absent' }
  | { readonly type: 'other' };

/** One backed-up path. */
export interface SavedPath {
  readonly relative: string;
  readonly absolute: string;
  readonly saved: Saved;
}

/** A backup run under `<state dir>/local/backup/<runId>/`. */
export interface Backup {
  readonly folder: string;
  readonly paths: readonly SavedPath[];
}

/** The mode of every file in a backup run: readable and writable by its owner alone. */
export const PRIVATE_FILE = 0o600;
/** The mode of a folder that holds such files. */
export const PRIVATE_FOLDER = 0o700;
const STATE_SOURCE = 'the kit state folder';
// Gzip adds a few bytes per block to data it cannot shrink.
const GZIP_SLACK_BYTES = 65_536;
const UNREADABLE_BLOB: ReadonlyMap<string, string> = new Map([
  ['ENOENT', 'it is gone'],
  ['ELOOP', 'it is a symlink'],
  ['ERR_BUFFER_TOO_LARGE', 'it holds more than 4 MiB'],
]);

/** The project folder that holds every backup run. */
export function backupsFolder(brand: Brand): string {
  return `${brand.stateDir}/local/backup`;
}

/** The project folder that holds an agent's proposal and the drafts waiting for `fix` (ADR-0019). */
export function fixFolder(brand: Brand): string {
  return `${brand.stateDir}/local/fix`;
}

function stateRefused(relative: string, problem: string, hint: string): PathSafetyError {
  return new PathSafetyError({ file: quoted(relative), location: STATE_SOURCE, problem, hint });
}

function stateFolders(brand: Brand): string[] {
  const folders = [backupsFolder(brand), fixFolder(brand), baseFolder(brand)];
  const prefixes = folders.flatMap((folder) =>
    folder.split('/').map((_, index, parts) => parts.slice(0, index + 1).join('/')),
  );
  return [...new Set(prefixes)];
}

// On macOS and Windows a name spelled otherwise, such as a `Local/` or `local/.GITIGNORE` that a repository brought,
// opens the same folder or file, but the ignore line in `.gitignore` and uninstall's rules for the backups and their
// ignore file name only the kit's own spelling.
function assertSpelled(relative: string, absolute: string, what = 'folders'): void {
  const name = path.basename(absolute);
  const names = readdirSync(path.dirname(absolute));
  if (names.includes(name)) return;
  const onDisk = names.find((entry) => foldedPath(entry) === foldedPath(name)) ?? name;
  throw stateRefused(
    relative,
    `is refused: it is spelled ${quoted(onDisk)} on disk, and the kit keeps its state only in ${what} spelled as it names them`,
    `rename ${quoted(onDisk)} to ${quoted(name)}, through another name first where case does not count, and run again`,
  );
}

/** The ignore file of the kit's local folder, which keeps backups and hook state out of git. */
export function localIgnoreFile(brand: Brand): string {
  return `${brand.stateDir}/local/.gitignore`;
}

/**
 * Refuses a kit state folder (`<state dir>`, `local/`, its `backup/` and `fix/`, or `base/`) that is a symlink, a junction,
 * not a folder or spelled otherwise on disk, and a `local/.gitignore` spelled otherwise, before the kit reads or
 * writes there: a link would put backups, which can hold copies of ignored files with tokens, where neither ignore
 * covers them, and let pruning delete files through it, and another spelling would show them in git status and let
 * uninstall delete them or their ignore file.
 */
export function assertRealStateFolders(rootReal: string, brand: Brand): void {
  for (const relative of stateFolders(brand)) {
    const absolute = confinedPath(rootReal, relative, STATE_SOURCE);
    const stats = lstatOrUndefined(absolute);
    if (stats === undefined) continue;
    if (stats.isDirectory() && !stats.isSymbolicLink()) {
      assertSpelled(relative, absolute);
      continue;
    }
    const what = stats.isSymbolicLink() ? 'a symlink' : 'not a folder';
    throw stateRefused(
      relative,
      `is refused: it is ${what}, and the kit keeps its state, backups included, only in real folders`,
      'replace it with a real folder, or remove it so the kit creates one, and run again',
    );
  }
  const ignore = confinedPath(rootReal, localIgnoreFile(brand), STATE_SOURCE);
  if (lstatOrUndefined(ignore) !== undefined) assertSpelled(localIgnoreFile(brand), ignore, 'files');
}

function isIgnoreAll(state: PathState | undefined): boolean {
  return state?.kind === 'file' && toLf(state.content).trim() === '*';
}

/**
 * Creates `<state dir>/local/` when it is missing, with its own `.gitignore` of `*`, which ignores the folder
 * and itself, so backups and hook state are never committed even if the user deletes the root ignore block. An
 * ignore file there that holds anything else is rewritten; one that is not a regular file is refused.
 */
export function ensureLocalFolder(rootReal: string, brand: Brand): void {
  const local = confinedPath(rootReal, `${brand.stateDir}/local`, STATE_SOURCE);
  ensureFolder(path.dirname(local), []);
  ensureFolder(local, [], PRIVATE_FOLDER);
  const relative = localIgnoreFile(brand);
  const ignore = confinedPath(rootReal, relative, STATE_SOURCE);
  const stats = lstatOrUndefined(ignore);
  if (stats !== undefined && !stats.isFile()) {
    const hint = 'remove it so the kit writes its own, and run again';
    throw stateRefused(
      relative,
      'is refused: it is not a regular file, so it may not ignore the backups',
      hint,
    );
  }
  if (!isIgnoreAll(stats === undefined ? undefined : readConfined(rootReal, relative, STATE_SOURCE))) {
    writeAtomically(ignore, '*\n');
  }
}

/** A new run ID for a time, `<yyyymmdd>T<hhmmssmmm>Z-<8 hex>` in UTC, so IDs sort by age. */
export function runId(at = new Date()): string {
  const stamp = at.toISOString().replace(/[-:.]/g, '');
  return `${stamp}-${randomBytes(4).toString('hex')}`;
}

/** What a path holds now, read without following a symlink. */
export function held(absolute: string): Saved {
  const stats = lstatOrUndefined(absolute);
  if (stats === undefined) return { type: 'absent' };
  if (stats.isSymbolicLink()) return { type: 'symlink', target: readlinkSync(absolute) };
  if (!stats.isFile()) return { type: 'other' };
  const bytes = readFileBytes(absolute);
  if (bytes === undefined) return { type: 'other' };
  return { type: 'file', blob: exactHash(bytes), mode: stats.mode & 0o777, bytes };
}

function readable({ relative, absolute }: { relative: string; absolute: string }): Saved {
  try {
    return held(absolute);
  } catch (error) {
    throw new ApplyError({
      file: relative,
      location: 'read before the backup',
      problem: `could not be read (${codeOf(error)}), so the kit wrote nothing`,
      hint: 'make it readable to you, or move it out of the way, and run again',
    });
  }
}

/**
 * What each path an apply will touch holds now, read without following a symlink and without writing anything.
 * A path the kit cannot read throws ApplyError naming it.
 */
export function currentPaths(targets: readonly { relative: string; absolute: string }[]): SavedPath[] {
  return targets.map((target) => ({ ...target, saved: readable(target) }));
}

function writeBlob(folder: string, saved: Saved): void {
  if (saved.type !== 'file') return;
  try {
    writeFileSync(path.join(folder, saved.blob), compressed(saved.bytes), { flag: 'wx', mode: PRIVATE_FILE });
  } catch (error) {
    // Two paths with the same bytes share one content-addressed blob.
    if (codeOf(error) !== 'EEXIST') throw error;
  }
}

function manifest(paths: readonly SavedPath[]): string {
  const entries = [...paths]
    .sort((left, right) => compareText(left.relative, right.relative))
    .map(({ relative, saved }): [string, unknown] => {
      if (saved.type === 'file') return [relative, { type: 'file', blob: saved.blob, mode: saved.mode }];
      return [relative, saved];
    });
  return `${JSON.stringify({ paths: Object.fromEntries(entries) }, null, 2)}\n`;
}

/**
 * Backs up every path an apply will touch, as {@link currentPaths} read them (#24): each file as a compressed
 * blob named by the sha256 of its bytes, plus a `manifest.json` that records whether each path was a file, a
 * symlink (with its target) or absent. Backups can hold copies of gitignored files, so each file is mode 0600.
 */
export function backUp(rootReal: string, paths: readonly SavedPath[], brand: Brand): Backup {
  ensureLocalFolder(rootReal, brand);
  const relative = `${backupsFolder(brand)}/${runId()}`;
  const folder = confinedPath(rootReal, relative, 'the kit backup folder');
  ensureFolder(folder, [], PRIVATE_FOLDER);
  for (const { saved } of paths) writeBlob(folder, saved);
  writeFileSync(path.join(folder, 'manifest.json'), manifest(paths), { flag: 'wx', mode: PRIVATE_FILE });
  return { folder: relative, paths };
}

/** Puts a path back as the backup recorded it: the same bytes and mode, the same symlink, or nothing. */
export function restore({ absolute, saved }: SavedPath): void {
  if (saved.type === 'other') return;
  if (saved.type === 'file') {
    ensureFolder(path.dirname(absolute), []);
    writeAtomically(absolute, saved.bytes, saved.mode);
    return;
  }
  const current = lstatOrUndefined(absolute);
  if (current !== undefined && !current.isDirectory()) unlinkSync(absolute);
  if (saved.type === 'symlink') symlinkSync(saved.target, absolute);
}

function badBackup(relative: string, why: string): ApplyError {
  return new ApplyError({
    file: quoted(relative),
    location: '',
    problem: `cannot be restored from: ${why}`,
    hint: 'restore the file from git or a backup of your own instead',
  });
}

function unreadableWhy(error: unknown): string {
  const code = codeOf(error);
  if (code.startsWith('Z_')) return 'it is not valid gzip';
  return UNREADABLE_BLOB.get(code) ?? `it could not be read (${code})`;
}

function unzippedBlob(absolute: string, relative: string): Buffer {
  try {
    const gzip = readFileBytes(absolute, MEMORY_FILE_BYTES + GZIP_SLACK_BYTES);
    if (gzip !== undefined) return gunzipSync(gzip, { maxOutputLength: MEMORY_FILE_BYTES });
  } catch (error) {
    throw badBackup(relative, unreadableWhy(error));
  }
  throw badBackup(relative, 'it is not a regular file of at most 4 MiB');
}

/**
 * The exact bytes of one blob in the backup folder `backup`. A repository can bring a backup folder, so output is
 * capped at doctor's limit for a memory file, and a blob that is missing, not gzip, larger or not the bytes
 * its name is the sha256 of throws ApplyError.
 */
export function readBackupBlob(rootReal: string, backup: string, blob: string): Buffer {
  const relative = `${backup}/${blob}`;
  const bytes = unzippedBlob(confinedPath(rootReal, relative, 'the kit backup folder'), relative);
  if (exactHash(bytes) !== blob) throw badBackup(relative, 'it does not hash to its name');
  return bytes;
}
