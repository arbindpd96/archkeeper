import { rmdirSync } from 'node:fs';
import path from 'node:path';
import type { Brand } from '../core/brand.js';
import { compareText } from '../core/text.js';
import { realOrUndefined } from '../hooks/runtime/project.js';
import { backupsFolder } from './backup.js';
import { baseFolder } from './blob-store.js';
import { confinedPath, linkTarget, lstatOrUndefined } from './project-files.js';

const LEFT_WHEN = new Set(['ENOTEMPTY', 'EEXIST', 'ENOENT']);

// Every folder above a project path, below the project root.
function foldersAbove(relative: string): string[] {
  const parts = relative.split('/').slice(0, -1);
  return parts.map((_, index) => parts.slice(0, index + 1).join('/'));
}

function deepestFirst(left: string, right: string): number {
  return right.split('/').length - left.split('/').length || compareText(left, right);
}

// Where a folder that is a link leads: without that folder the user's link would point to nothing, and the kit could
// write through it no more.
function linkedFrom(rootReal: string, folder: string): string[] {
  try {
    const absolute = path.join(rootReal, ...folder.split('/'));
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
    if (LEFT_WHEN.has((error as NodeJS.ErrnoException).code ?? '')) return [];
    const reason = error instanceof Error ? error.message : String(error);
    return [`${folder} is empty but could not be removed: ${reason}`];
  }
}

/**
 * Removes each folder an apply's deletes left empty once the lock is written, deepest first, so a folder that held
 * only emptied folders goes too: the folders above each deleted path and the base blob folder, never the project
 * root, and never the backup folder or a folder above it. A folder that still holds anything stays, as does one that a
 * link above another deleted path leads to; a folder that cannot be removed is a warning, since the apply has succeeded.
 */
export function removeEmptiedFolders(rootReal: string, deleted: readonly string[], brand: Brand): string[] {
  const backup = new Set(foldersAbove(`${backupsFolder(brand)}/run`));
  const candidates = new Set([...deleted.flatMap(foldersAbove), baseFolder(brand)]);
  const linked = new Set([...candidates].flatMap((folder) => linkedFrom(rootReal, folder)));
  const isLinked = (folder: string): boolean =>
    linked.has(realOrUndefined(path.join(rootReal, ...folder.split('/'))) ?? '');
  const goes = [...candidates].filter((folder) => !backup.has(folder) && !isLinked(folder));
  return goes.sort(deepestFirst).flatMap((folder) => removeIfEmpty(rootReal, folder));
}
