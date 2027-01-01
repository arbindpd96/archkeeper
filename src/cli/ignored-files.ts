import { type Dirent, readdirSync } from 'node:fs';
import path from 'node:path';
import type { Brand } from '../core/brand.js';
import type { Lock } from '../core/lock.js';
import { foldedPath, joined } from '../core/paths.js';
import type { Snapshot } from '../core/plan-types.js';
import { type Ignored, ignoreTargets } from '../core/uninstall-ignore.js';
import { lstatOrUndefined } from './project-files.js';

// Folders the search for a nested ignored name never reads: git's own and installed packages; the state folder too.
const UNSEARCHED = new Set(['.git', 'node_modules', '.venv']);
const SEARCHED_FOLDERS = 5000;

interface Searched {
  readonly found: string[];
  readonly below: string[];
}

// A folder the search cannot read may hold such a name, so the caller counts every name not found yet as `unsearched`.
function searchedEntries(rootReal: string, folder: string): Dirent[] | undefined {
  try {
    return readdirSync(path.join(rootReal, folder), { withFileTypes: true });
  } catch {
    return undefined;
  }
}

// Names match in any case, as git matches them where case does not count; a symlink is never followed.
function searchedFolder(
  entries: readonly Dirent[],
  folder: string,
  names: ReadonlyMap<string, string>,
  stateDir: string,
): Searched {
  const at = (name: string): string => joined(folder, name);
  const found = entries.filter((entry) => names.has(foldedPath(entry.name))).map((entry) => at(entry.name));
  const below = entries
    .filter((entry) => entry.isDirectory() && !UNSEARCHED.has(entry.name) && at(entry.name) !== stateDir)
    .map((entry) => at(entry.name));
  return { found, below };
}

// The search goes on until each name has a path spelled exactly so, since where case counts git ignores only that one.
// Past the folder cap, or at a folder it cannot read, each name not found yet counts as `unsearched`.
function nestedNames(rootReal: string, names: readonly string[], stateDir: string): Ignored {
  const wanted = new Map(names.map((name) => [foldedPath(name), name]));
  const found = new Map<string, 'found' | 'unsearched'>();
  const queue = [''];
  for (let read = 0; queue.length > 0 && wanted.size > 0; read += 1) {
    const folder = queue.shift() ?? '';
    const entries = read < SEARCHED_FOLDERS ? searchedEntries(rootReal, folder) : undefined;
    if (entries === undefined) {
      for (const name of wanted.values()) found.set(name, 'unsearched');
      return found;
    }
    const searched = searchedFolder(entries, folder, wanted, stateDir);
    for (const file of searched.found) {
      found.set(file, 'found');
      const name = path.posix.basename(file);
      if (wanted.get(foldedPath(name)) === name) wanted.delete(foldedPath(name));
    }
    queue.push(...searched.below);
  }
  return found;
}

/**
 * The files that the kit's `.gitignore` blocks name one by one and the project holds, in any folder.
 * Update and uninstall keep a block that ignores one, or may ignore one where the search was incomplete.
 */
export function presentIgnoreTargets(
  rootReal: string,
  lock: Lock | undefined,
  snapshot: Snapshot,
  brand: Brand,
): Ignored {
  if (lock === undefined) return new Map();
  const targets = ignoreTargets(lock, snapshot, brand);
  const atRoot = targets
    .filter((target) => lstatOrUndefined(path.join(rootReal, target.path)) !== undefined)
    .map((target) => target.path);
  const below = targets.filter((target) => target.anywhere && !atRoot.includes(target.path));
  const names = below.map((target) => target.path);
  return new Map([
    ...atRoot.map((file) => [file, 'found'] as const),
    ...nestedNames(rootReal, names, brand.stateDir),
  ]);
}
