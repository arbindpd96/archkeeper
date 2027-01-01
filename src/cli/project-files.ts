import {
  type BigIntStats,
  closeSync,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  type Stats,
  statSync,
} from 'node:fs';
import path from 'node:path';
import { ApplyError, PathSafetyError } from '../core/errors.js';
import { MAX_NESTING, tooDeepAt } from '../core/json.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { assertSafePath, pathSafetyProblem } from '../core/path-safety.js';
import type { PathState, Snapshot } from '../core/plan-types.js';
import { LOCAL_SETTINGS_FILE } from '../core/targets.js';
import { quoted } from '../core/text.js';
import { isInside, realOrUndefined, SAFE_READ } from '../system/project.js';
import { codeOf } from './thrown.js';

/** Decodes UTF-8 text, keeping a byte-order mark, and throws where the bytes are not valid. */
export const STRICT_UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const SETTINGS: ReadonlySet<string> = new Set([SETTINGS_FILE, LOCAL_SETTINGS_FILE]);

/** An absolute path as the kit names it: from the project root, with `/` on every system. */
export function projectPath(rootReal: string, absolute: string): string {
  return path.relative(rootReal, absolute).split(path.sep).join('/');
}

/** The status of a path without following a symlink, or undefined when nothing is there. */
export function lstatOrUndefined(absolute: string): Stats | undefined {
  try {
    return lstatSync(absolute);
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes(codeOf(error))) return undefined;
    throw error;
  }
}

/** Whether something is at a path; one that cannot be looked up counts as there. */
export function isThere(absolute: string): boolean {
  try {
    return lstatOrUndefined(absolute) !== undefined;
  } catch {
    return true;
  }
}

const UNLINK_HINT = 'replace the symlink with a real folder inside the project, or remove it, and run again';
const BROKEN_LINK = new Set(['ENOENT', 'ENOTDIR', 'ELOOP']);

function deepestExisting(absolute: string): string {
  let current = absolute;
  while (lstatOrUndefined(current) === undefined) {
    const parent = path.dirname(current);
    if (parent === current) return current;
    current = parent;
  }
  return current;
}

function refused(relative: string, source: string, problem: string, hint = UNLINK_HINT): PathSafetyError {
  return new PathSafetyError({
    file: quoted(relative),
    location: source,
    problem: `is refused as a write or delete target: it ${problem}`,
    hint,
  });
}

/** Where a symlink leads, or undefined when that is nothing or a loop; throws when it cannot be looked up. */
export function linkTarget(absolute: string): string | undefined {
  try {
    return realpathSync.native(absolute);
  } catch (error) {
    if (BROKEN_LINK.has(codeOf(error))) return undefined;
    throw error;
  }
}

// realpath fails on a symlink to a missing target or a loop, as in a dotfiles setup whose target is gone.
function resolvedFolder(
  rootReal: string,
  folder: string,
  relative: string,
  source: string,
): { existing: string; real: string } {
  let existing = folder;
  try {
    existing = deepestExisting(folder);
    return { existing, real: realpathSync.native(existing) };
  } catch (error) {
    const code = codeOf(error);
    if (!BROKEN_LINK.has(code)) {
      const hint = 'make the folders on its path readable to you, and run again';
      throw refused(relative, source, `cannot be resolved (${code})`, hint);
    }
    const link = projectPath(rootReal, existing);
    const hint = `remove or repoint the broken symlink ${link}, and run again`;
    throw refused(relative, source, `resolves through ${link}, a symlink to nothing (${code})`, hint);
  }
}

/**
 * Resolves a project-relative path under the real project root, refusing it when it fails the path-safety checks
 * or when a symlinked folder on its way resolves (via realpath) outside the project or into `.git` (#23).
 */
export function confinedPath(rootReal: string, relative: string, source: string): string {
  assertSafePath(relative, source);
  const target = path.join(rootReal, relative);
  const folder = resolvedFolder(rootReal, path.dirname(target), relative, source);
  const { existing } = folder;
  if (!isInside(rootReal, folder.real)) {
    throw refused(relative, source, 'resolves through a symlink to a place outside the project');
  }
  const real = path.relative(rootReal, folder.real);
  const resolved = [...real.split(path.sep), ...path.relative(existing, target).split(path.sep)];
  const problem = pathSafetyProblem(resolved.filter((segment) => segment !== '').join('/'));
  if (problem !== undefined) {
    throw refused(relative, source, `resolves through a symlink to a path that ${problem}`);
  }
  return target;
}

/**
 * Reads the bytes of a regular file without following a symlink or waiting on a FIFO, or returns undefined when
 * what it opens is not a regular file, such as a FIFO swapped in after an lstat, holds over `maxBytes`,
 * or is not one the caller `accepts` by the status of the opened file.
 */
export function readFileBytes(
  absolute: string,
  maxBytes = Infinity,
  accepts: (opened: BigIntStats) => boolean = () => true,
): Buffer | undefined {
  const descriptor = openSync(absolute, SAFE_READ);
  try {
    const stats = fstatSync(descriptor, { bigint: true });
    return stats.isFile() && stats.size <= maxBytes && accepts(stats) ? readFileSync(descriptor) : undefined;
  } finally {
    closeSync(descriptor);
  }
}

/**
 * Whether the path still leads to the file that was opened, and not through a folder swapped for a link meanwhile. File
 * numbers are 64 bits wide on Windows, where two files can share one once it is rounded to a number.
 */
export function stillAt(real: string, opened: BigIntStats): boolean {
  const now = lstatSync(real, { bigint: true, throwIfNoEntry: false });
  return now?.ino === opened.ino && now.dev === opened.dev && realOrUndefined(real) === real;
}

// The device and inode of a folder, since two real paths can name one: macOS shows /Users under /System/Volumes/Data.
function identityOf(folder: string): string {
  try {
    const { dev, ino } = statSync(folder, { bigint: true });
    return `${String(dev)}:${String(ino)}`;
  } catch {
    return folder;
  }
}

/** What a folder goes by, whichever real path names it: that path, and its device and inode. */
export function namesOf(folder: string): string[] {
  return [folder, identityOf(folder)];
}

/** Whether a folder is one of those whose {@link namesOf} are `known`. */
export function isOneOf(folder: string, known: ReadonlySet<string>): boolean {
  return namesOf(folder).some((name) => known.has(name));
}

/** A folder and every folder above it, the nearest first. */
export function withFoldersAbove(folder: string): string[] {
  const parent = path.dirname(folder);
  return parent === folder ? [folder] : [folder, ...withFoldersAbove(parent)];
}

/** Whether a folder is `top` or lies below it, whichever real paths name the two. */
export function isAtOrBelow(folder: string, top: string): boolean {
  const known = new Set(namesOf(top));
  return withFoldersAbove(folder).some((one) => isOneOf(one, known));
}

/**
 * A settings file's text as Claude Code reads it, through any symlink, or undefined when it cannot be read or nests
 * too deep to parse. Only for a warning: what the kit writes is planned from {@link readConfined}, which follows none.
 */
export function settingsTextThroughLinks(absolute: string): string | undefined {
  try {
    const text = readFileBytes(realpathSync.native(absolute))?.toString('utf8');
    return text === undefined || tooDeepAt(text) !== undefined ? undefined : text;
  } catch {
    return undefined;
  }
}

function readText(absolute: string): PathState {
  const bytes = readFileBytes(absolute);
  if (bytes === undefined) return { kind: 'other' };
  try {
    return { kind: 'file', content: STRICT_UTF8.decode(bytes) };
  } catch (error) {
    // A file that is not UTF-8 text cannot be merged without changing its bytes, so it counts as not a text file.
    if (codeOf(error) === 'ERR_ENCODING_INVALID_ENCODED_DATA') return { kind: 'other' };
    throw error;
  }
}

function readState(absolute: string): PathState | undefined {
  const stats = lstatOrUndefined(absolute);
  if (stats === undefined) return undefined;
  if (stats.isSymbolicLink()) return { kind: 'symlink' };
  return stats.isFile() ? readText(absolute) : { kind: 'other' };
}

function unreadable(file: string, location: string, why: string, fix: string): ApplyError {
  return new ApplyError({
    file,
    location,
    problem: `could not be read (${why}), so the kit wrote nothing`,
    hint: `${fix}, or move it out of the way, and run again`,
  });
}

/**
 * Reads what is at a project path, after confining it (#23), without following a symlink: a UTF-8 text file with
 * its content, a symlink, anything else (a folder, a FIFO or a file that is not UTF-8 text), or undefined when
 * nothing is there. A path the kit cannot read, such as one without read permission or a settings file nested too
 * deep to parse, throws ApplyError.
 */
export function readConfined(rootReal: string, relative: string, source: string): PathState | undefined {
  const absolute = confinedPath(rootReal, relative, source);
  let state: PathState | undefined;
  try {
    state = readState(absolute);
  } catch (error) {
    throw unreadable(relative, source, codeOf(error), 'make it readable to you');
  }
  if (state?.kind === 'file' && SETTINGS.has(relative) && tooDeepAt(state.content) !== undefined) {
    const why = `its JSON nests more than ${String(MAX_NESTING)} levels deep`;
    throw unreadable(relative, source, why, 'fix its JSON');
  }
  return state;
}

/** A project file's text, or undefined when it is absent or not a regular text file. */
export function textAt(rootReal: string, file: string): string | undefined {
  const state = readConfined(rootReal, file, 'read for the plan');
  return state?.kind === 'file' ? state.content : undefined;
}

// The kit never writes the local settings, but a hook registered there may run a kit bundle; where they cannot be
// read safely, such as through a link out of the project, they count as a file the kit cannot read, which keeps
// every bundle.
function localSettings(rootReal: string): PathState | undefined {
  try {
    return readConfined(rootReal, LOCAL_SETTINGS_FILE, 'read for the plan');
  } catch (error) {
    if (error instanceof PathSafetyError || error instanceof ApplyError) return { kind: 'other' };
    throw error;
  }
}

/**
 * Reads each project path the plan needs, after confining it to the project (#23), and the local settings, whose
 * hook registrations keep the bundles they run.
 */
export function readSnapshot(rootReal: string, paths: readonly string[]): Snapshot {
  const snapshot = new Map<string, PathState>();
  for (const relative of paths) {
    const state = readConfined(rootReal, relative, 'read for the plan');
    if (state !== undefined) snapshot.set(relative, state);
  }
  const local = snapshot.has(LOCAL_SETTINGS_FILE) ? undefined : localSettings(rootReal);
  if (local !== undefined) snapshot.set(LOCAL_SETTINGS_FILE, local);
  return snapshot;
}

/**
 * Every regular file under a project folder, at a path the kit may write, in no set order, for a run that moves or
 * deletes a kit folder's files: a symlink is never followed or listed, and a folder `skipped` names is not read.
 */
export function regularFiles(
  rootReal: string,
  folder: string,
  source: string,
  skipped: (folder: string) => boolean = () => false,
): string[] {
  const absolute = confinedPath(rootReal, folder, source);
  if (lstatOrUndefined(absolute)?.isDirectory() !== true) return [];
  return readdirSync(absolute, { withFileTypes: true }).flatMap((entry) => {
    const child = `${folder}/${entry.name}`;
    if (pathSafetyProblem(child) !== undefined) return [];
    if (entry.isDirectory()) return skipped(child) ? [] : regularFiles(rootReal, child, source, skipped);
    return entry.isFile() ? [child] : [];
  });
}
