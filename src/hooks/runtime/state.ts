import { randomBytes } from 'node:crypto';
import {
  closeSync,
  constants,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  realpathSync,
  renameSync,
  writeSync,
} from 'node:fs';
import path from 'node:path';
import { BRAND, type Brand } from '../../core/brand.js';
import { exactHash } from '../../core/hash.js';
import { isRecord } from '../../core/text.js';
import { removeWithRetry, withRetry } from '../../system/busy-files.js';
import { isInside, NO_FOLLOW, readRegularFile } from '../../system/project.js';

const PRIVATE_FOLDER = 0o700;
const PRIVATE_FILE = 0o600;
const IGNORE_ALL = '*\n';
const IGNORE_FILE = '.gitignore';
const MAX_STATE_BYTES = 1_000_000;
const STATE_NAME = /^(?!\.{1,2}(?:\/|$))[\w.-]+(?:\/(?!\.{1,2}(?:\/|$))[\w.-]+)*$/;
// Created exclusively, so a file or link planted at the temp name is never written through.
const CREATE_FLAGS = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | NO_FOLLOW;

/** The outcome of a state write: written, or skipped with the reason the hook reports on stderr. */
export type StateWrite = { readonly written: true } | { readonly written: false; readonly problem: string };

/** The outcome of {@link prepareLocalState}: as of a write, and whether the folder was not there before. */
export type Prepared =
  { readonly written: true; readonly isNew: boolean } | { readonly written: false; readonly problem: string };

/** A path under `local/`, then the project's real root. */
type Checked = readonly [checked: string, rootReal: string];

// A refused state write is never redirected (ADR-0015): it throws, and the hook reports the message.
function refused(folder: string, problem: string): never {
  throw new Error(`${folder} ${problem}`);
}

// Every folder on the way must be a real one that lies inside the project. A missing one is created only for a write,
// so a read changes nothing on disk.
function ensureRealFolder(folder: string, rootReal: string, create: boolean): void {
  let stats = lstatSync(folder, { throwIfNoEntry: false });
  if (stats === undefined) {
    if (!create) refused(folder, 'does not exist');
    // Recursive, so that it is no error when another hook makes the folder first.
    mkdirSync(folder, { mode: PRIVATE_FOLDER, recursive: true });
    stats = lstatSync(folder);
  }
  if (stats.isSymbolicLink()) refused(folder, 'is a symlink');
  if (!stats.isDirectory()) refused(folder, 'is not a folder');
  if (!isInside(rootReal, realpathSync.native(folder))) refused(folder, 'resolves outside the project');
}

// Whether a file is there; anything else at its place is refused.
function hasFile(file: string): boolean {
  const stats = lstatSync(file, { throwIfNoEntry: false });
  if (stats !== undefined && !stats.isFile()) refused(file, 'is not a regular file');
  return stats !== undefined;
}

// O_NOFOLLOW guards only the last name, so a folder swapped for a link after its check is caught here instead.
function writeExclusively(file: string, content: string, rootReal: string): void {
  const temp = path.join(path.dirname(file), `.${path.basename(file)}.${randomBytes(6).toString('hex')}.tmp`);
  const descriptor = openSync(temp, CREATE_FLAGS, PRIVATE_FILE);
  try {
    try {
      if (!isInside(rootReal, realpathSync.native(path.dirname(temp)))) {
        refused(path.dirname(file), 'moved outside the project');
      }
      writeSync(descriptor, content);
    } finally {
      closeSync(descriptor);
    }
    withRetry(() => {
      renameSync(temp, file);
    });
  } catch (error) {
    removeWithRetry(temp);
    throw error;
  }
}

/** A list that cannot be opened for a moment must not count as missing: the next write would start it afresh. */
const readSmall = (file: string): string | null => withRetry(() => readRegularFile(file, MAX_STATE_BYTES));

// Whatever creates local/ writes its .gitignore of `*`, which ignores the folder and itself (ADR-0014). A read asks for
// it too, so it never takes state that a refused write could not have made or replaced.
function ensureIgnoreAll(local: string, rootReal: string, create: boolean): void {
  const ignore = path.join(local, IGNORE_FILE);
  const text = hasFile(ignore) ? readSmall(ignore) : null;
  if (text?.replaceAll('\r', '').trim() === '*') return;
  if (!create) refused(ignore, 'does not ignore everything');
  writeExclusively(ignore, IGNORE_ALL, rootReal);
}

/** `<state dir>/local/`, checked to be a real folder inside the project that ignores all, and created so if asked. */
function localFolder(projectDir: string, brand: Brand, create: boolean): Checked {
  const rootReal = realpathSync.native(projectDir);
  const local = path.join(projectDir, brand.stateDir, 'local');
  ensureRealFolder(path.dirname(local), rootReal, create);
  ensureRealFolder(local, rootReal, create);
  ensureIgnoreAll(local, rootReal, create);
  return [local, rootReal];
}

/** Where `<state dir>/local/<name>` is, with every folder on the way checked, and created when `create` is set. */
function stateFile(projectDir: string, name: string, brand: Brand, create: boolean): Checked {
  if (!STATE_NAME.test(name) || name === IGNORE_FILE) {
    refused(name, 'is not a plain relative state name');
  }
  const [local, rootReal] = localFolder(projectDir, brand, create);
  const parts = name.split('/');
  let folder = local;
  for (const part of parts.slice(0, -1)) {
    folder = path.join(folder, part);
    ensureRealFolder(folder, rootReal, create);
  }
  const file = path.join(folder, parts.at(-1) ?? '');
  hasFile(file);
  return [file, rootReal];
}

/** What tells this folder on this disk from any other: its real path and the inode of its `local/`. */
export function placeOf(rootReal: string, brand: Brand): string {
  const local = path.join(rootReal, brand.stateDir, 'local');
  return `${rootReal}\0${String(lstatSync(local, { bigint: true }).ino)}`;
}

/**
 * Writes hook state to `<state dir>/local/<name>` for the user alone; an object as JSON, for {@link readOwnState}.
 * It renames a new file into place, so a hardlink planted at the name is never written through.
 * A refused write, as for a symlink there, is skipped, and the reason returned for the hook to report (ADR-0015).
 */
export function writeState(
  projectDir: string,
  name: string,
  content: string | object,
  brand: Brand = BRAND,
): StateWrite {
  try {
    const [file, rootReal] = stateFile(projectDir, name, brand, true);
    const text =
      typeof content === 'string'
        ? content
        : `${JSON.stringify({ ...content, place: exactHash(placeOf(rootReal, brand)) })}\n`;
    writeExclusively(file, text, rootReal);
    return { written: true };
  } catch (error) {
    return { written: false, problem: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Reads an object that {@link writeState} wrote in this very folder, or undefined when it is missing or damaged.
 * State of another folder counts as missing, also where it came along with the project's files.
 */
export function readOwnState(
  projectDir: string,
  name: string,
): Readonly<Record<string, unknown>> | undefined {
  try {
    const [file, rootReal] = stateFile(projectDir, name, BRAND, false);
    const value: unknown = JSON.parse(readSmall(file) ?? '');
    const isOwn = isRecord(value) && value.place === exactHash(placeOf(rootReal, BRAND));
    return isOwn ? { ...value, place: undefined } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Creates `<state dir>/local/` with its `.gitignore`, as a state write does (ADR-0014).
 * What a skill writes there later, such as the active-feature pointer, is then ignored from the start.
 * A refused folder is left alone, and the reason returned for the hook to report.
 */
export function prepareLocalState(projectDir: string, brand: Brand = BRAND): Prepared {
  try {
    const local = path.join(projectDir, brand.stateDir, 'local');
    const isNew = lstatSync(local, { throwIfNoEntry: false }) === undefined;
    localFolder(projectDir, brand, true);
    return { written: true, isNew };
  } catch (error) {
    return { written: false, problem: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Reads hook state from `<state dir>/local/<name>`, or null when it is missing or not a small regular file.
 * Also null when `local/` is not as a write leaves it: a real folder whose `.gitignore` ignores everything.
 */
export function readState(projectDir: string, name: string, brand: Brand = BRAND): string | null {
  try {
    return readSmall(stateFile(projectDir, name, brand, false)[0]);
  } catch {
    return null;
  }
}

/** Removes `<state dir>/local/<name>` if it is there, and says whether it could. An unsafe folder is left alone. */
export function removeState(projectDir: string, name: string, brand: Brand = BRAND): boolean {
  try {
    return removeWithRetry(stateFile(projectDir, name, brand, false)[0]);
  } catch {
    return false;
  }
}

/** At most a hundred files of such a name in `<state dir>/local/<folder>`, and when each was saved. */
export function listState(
  projectDir: string,
  folder: string,
  names: RegExp,
): { readonly name: string; readonly savedAt: number }[] {
  try {
    const dir = path.dirname(stateFile(projectDir, `${folder}/any`, BRAND, false)[0]);
    const found = readdirSync(dir).filter((name) => names.test(name));
    return found.slice(0, 100).flatMap((name) => {
      const stats = lstatSync(path.join(dir, name), { throwIfNoEntry: false });
      return stats?.isFile() === true ? [{ name, savedAt: stats.mtimeMs }] : [];
    });
  } catch {
    return [];
  }
}

/** Reads hook state that is kept as JSON, or undefined when {@link readState} finds none or it is damaged. */
export function readJsonState(projectDir: string, name: string, brand: Brand = BRAND): unknown {
  try {
    return JSON.parse(readState(projectDir, name, brand) ?? '');
  } catch {
    return undefined;
  }
}
