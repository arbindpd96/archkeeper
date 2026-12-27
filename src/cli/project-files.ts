import {
  closeSync,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  type Stats,
} from 'node:fs';
import path from 'node:path';
import type { Brand } from '../core/brand.js';
import { ApplyError, PathSafetyError } from '../core/errors.js';
import type { Lock } from '../core/lock.js';
import { assertSafePath, pathSafetyProblem } from '../core/path-safety.js';
import type { PathState, Snapshot } from '../core/plan-types.js';
import { LOCAL_SETTINGS_FILE } from '../core/targets.js';
import { quoted } from '../core/text.js';
import { ignoreTargets } from '../core/uninstall-ignore.js';
import { SAFE_READ } from '../hooks/runtime/project.js';

const STRICT_UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** The status of a path without following a symlink, or undefined when nothing is there. */
export function lstatOrUndefined(absolute: string): Stats | undefined {
  try {
    return lstatSync(absolute);
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code === 'ENOENT' || code === 'ENOTDIR') return undefined;
    throw error;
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

function codeOf(error: unknown): string {
  return (error as NodeJS.ErrnoException).code ?? String(error);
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
    const link = path.relative(rootReal, existing).split(path.sep).join('/');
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
  const target = path.join(rootReal, ...relative.split('/'));
  const folder = resolvedFolder(rootReal, path.dirname(target), relative, source);
  const { existing } = folder;
  const real = path.relative(rootReal, folder.real);
  if (real === '..' || real.startsWith(`..${path.sep}`) || path.isAbsolute(real)) {
    throw refused(relative, source, 'resolves through a symlink to a place outside the project');
  }
  const resolved = [...real.split(path.sep), ...path.relative(existing, target).split(path.sep)];
  const problem = pathSafetyProblem(resolved.filter((segment) => segment !== '').join('/'));
  if (problem !== undefined) {
    throw refused(relative, source, `resolves through a symlink to a path that ${problem}`);
  }
  return target;
}

/**
 * Reads the bytes of a regular file without following a symlink or waiting on a FIFO, or returns undefined when
 * what it opens is not a regular file, such as a FIFO swapped in after an lstat.
 */
export function readFileBytes(absolute: string): Buffer | undefined {
  const descriptor = openSync(absolute, SAFE_READ);
  try {
    return fstatSync(descriptor).isFile() ? readFileSync(descriptor) : undefined;
  } finally {
    closeSync(descriptor);
  }
}

function readText(absolute: string): PathState {
  const bytes = readFileBytes(absolute);
  if (bytes === undefined) return { kind: 'other' };
  try {
    return { kind: 'file', content: STRICT_UTF8.decode(bytes) };
  } catch (error) {
    // A file that is not UTF-8 text cannot be merged without changing its bytes, so it counts as not a text file.
    const notText = (error as NodeJS.ErrnoException).code === 'ERR_ENCODING_INVALID_ENCODED_DATA';
    if (notText) return { kind: 'other' };
    throw error;
  }
}

function readState(absolute: string): PathState | undefined {
  const stats = lstatOrUndefined(absolute);
  if (stats === undefined) return undefined;
  if (stats.isSymbolicLink()) return { kind: 'symlink' };
  return stats.isFile() ? readText(absolute) : { kind: 'other' };
}

/**
 * Reads what is at a project path, after confining it (#23), without following a symlink: a UTF-8 text file with
 * its content, a symlink, anything else (a folder, a FIFO or a file that is not UTF-8 text), or undefined when
 * nothing is there. A path the kit cannot read, such as one without read permission, throws ApplyError.
 */
export function readConfined(rootReal: string, relative: string, source: string): PathState | undefined {
  const absolute = confinedPath(rootReal, relative, source);
  try {
    return readState(absolute);
  } catch (error) {
    throw new ApplyError({
      file: relative,
      location: source,
      problem: `could not be read (${codeOf(error)}), so the kit wrote nothing`,
      hint: 'make it readable to you, or move it out of the way, and run again',
    });
  }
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

/**
 * The files the kit's `.gitignore` blocks name one by one that the project holds, such as `CLAUDE.local.md`: update
 * and uninstall keep each block that ignores one (decision 93). None without a lock.
 */
export function presentIgnoreTargets(
  rootReal: string,
  lock: Lock | undefined,
  snapshot: Snapshot,
  brand: Brand,
): string[] {
  if (lock === undefined) return [];
  return ignoreTargets(lock, snapshot, brand).filter(
    (target) => lstatOrUndefined(path.join(rootReal, target)) !== undefined,
  );
}
