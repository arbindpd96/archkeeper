import { rmdirSync } from 'node:fs';
import type { Brand } from '../core/brand.js';
import { compareText } from '../core/text.js';
import { backupsFolder } from './backup.js';
import { baseFolder } from './blob-store.js';
import { confinedPath, lstatOrUndefined } from './project-files.js';

const LEFT_WHEN = new Set(['ENOTEMPTY', 'EEXIST', 'ENOENT']);

// Every folder above a project path, below the project root.
function foldersAbove(relative: string): string[] {
  const parts = relative.split('/').slice(0, -1);
  return parts.map((_, index) => parts.slice(0, index + 1).join('/'));
}

function deepestFirst(left: string, right: string): number {
  return right.split('/').length - left.split('/').length || compareText(left, right);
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
 * root, and never the backup folder or a folder above it. A folder that still holds anything stays; a folder that
 * cannot be removed is a warning, since the apply has succeeded.
 */
export function removeEmptiedFolders(rootReal: string, deleted: readonly string[], brand: Brand): string[] {
  const backup = new Set(foldersAbove(`${backupsFolder(brand)}/run`));
  const candidates = new Set([...deleted.flatMap(foldersAbove), baseFolder(brand)]);
  return [...candidates]
    .filter((folder) => !backup.has(folder))
    .sort(deepestFirst)
    .flatMap((folder) => removeIfEmpty(rootReal, folder));
}
