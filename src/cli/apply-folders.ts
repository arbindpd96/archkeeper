import { rmdirSync } from 'node:fs';
import path from 'node:path';
import type { Brand } from '../core/brand.js';
import { compareText } from '../core/text.js';
import { realOrUndefined } from '../system/project.js';
import { backupsFolder } from './backup.js';
import { baseFolder } from './blob-store.js';
import { confinedPath, linkTarget, lstatOrUndefined } from './project-files.js';
import { codeOf, reasonOf } from './thrown.js';

const LEFT_WHEN = new Set(['ENOTEMPTY', 'EEXIST', 'ENOENT']);

// Every folder above a project path, below the project root.
function parentFolders(relative: string): string[] {
  const parts = relative.split('/').slice(0, -1);
  return parts.map((_, index) => parts.slice(0, index + 1).join('/'));
}

function deepestFirst(left: string, right: string): number {
  return right.split('/').length - left.split('/').length || compareText(left, right);
}

// Without the folder it leads to, the user's link would point to nothing, and the kit could not write through it.
function linkedFrom(rootReal: string, folder: string): string[] {
  try {
    const absolute = path.join(rootReal, folder);
    if (lstatOrUndefined(absolute)?.isSymbolicLink() !== true) return [];
    return [linkTarget(absolute) ?? absolute];
  } catch {
    return [];
  }
}

// rmdir removes only an empty folder, and never through a symlink, so a folder anything still holds stays.
function removeIfEmpty(rootReal: string, folder: string): string[] {
  try {
    const absolute = confinedPath(rootReal, folder, 'removed once empty');
    if (lstatOrUndefined(absolute)?.isDirectory() === true) rmdirSync(absolute);
    return [];
  } catch (error) {
    if (LEFT_WHEN.has(codeOf(error))) return [];
    return [`${folder} is empty but could not be removed: ${reasonOf(error)}`];
  }
}

/**
 * Removes each folder that an apply's deletes left empty, deepest first; never the project root or the backups.
 * A folder that cannot be removed is a warning, since the apply has succeeded by then.
 */
export function removeEmptiedFolders(rootReal: string, deleted: readonly string[], brand: Brand): string[] {
  const backup = new Set(parentFolders(`${backupsFolder(brand)}/run`));
  const candidates = new Set([...deleted.flatMap(parentFolders), baseFolder(brand)]);
  const linked = new Set([...candidates].flatMap((folder) => linkedFrom(rootReal, folder)));
  const isLinked = (folder: string): boolean =>
    linked.has(realOrUndefined(path.join(rootReal, folder)) ?? '');
  const goes = [...candidates].filter((folder) => !backup.has(folder) && !isLinked(folder));
  return goes.sort(deepestFirst).flatMap((folder) => removeIfEmpty(rootReal, folder));
}
