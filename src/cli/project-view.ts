import { readdirSync } from 'node:fs';
import path from 'node:path';
import { STRICT_UTF8 } from '../core/doctor/memory-file.js';
import type { ProjectView } from '../core/stack-profile.js';
import { compareText } from '../core/text.js';
import { confinedPath, lstatOrUndefined, readConfined, readFileBytes } from './project-files.js';

const SOURCE = 'read to detect the stack';
const MAX_MANIFEST_BYTES = 1024 * 1024;

function folderView(rootReal: string): ProjectView {
  return {
    list: (folder) => {
      if (folder === '') return readdirSync(rootReal).sort(compareText);
      if (lstatOrUndefined(path.join(rootReal, folder))?.isDirectory() !== true) return [];
      return readdirSync(confinedPath(rootReal, folder, SOURCE)).sort(compareText);
    },
    read: (file) => {
      const state = readConfined(rootReal, file, SOURCE);
      return state?.kind === 'file' ? state.content : undefined;
    },
  };
}

// Undefined when the folder cannot be checked, say for lack of permission.
// The lookup above the project then ends: it only names the package manager, so it never fails detection.
function isRepositoryRoot(folder: string): boolean | undefined {
  try {
    return lstatOrUndefined(path.join(folder, '.git')) !== undefined;
  } catch {
    return undefined;
  }
}

/**
 * The folders from the project's parent up to the root of the git repository that holds it; none without one.
 * They let a workspace package use its workspace's package manager.
 */
export function foldersAbove(rootReal: string): string[] {
  const folders: string[] = [];
  let folder = rootReal;
  for (let root = isRepositoryRoot(folder); root !== true; root = isRepositoryRoot(folder)) {
    const parent = path.dirname(folder);
    if (root === undefined || parent === folder) return [];
    folders.push(parent);
    folder = parent;
  }
  return folders;
}

/**
 * The project as the map's seed reads it, which opens the manifests of many packages.
 * One that is over 1 MiB, unreadable or outside the project counts as absent, since a map without it is still right.
 */
export function mapView(rootReal: string): ProjectView {
  const read = (file: string): string | undefined => {
    try {
      const absolute = confinedPath(rootReal, file, 'read for the map');
      // Windows opens a symlink like the file it leads to, so it is looked at first.
      if (lstatOrUndefined(absolute)?.isFile() !== true) return undefined;
      const bytes = readFileBytes(absolute, MAX_MANIFEST_BYTES);
      return bytes === undefined ? undefined : STRICT_UTF8.decode(bytes);
    } catch {
      return undefined;
    }
  };
  return { ...folderView(rootReal), read };
}

/**
 * The project at `rootReal` as stack detection reads it: confined, in a fixed order and never through a symlink.
 * So a `.claude` linked to a dotfiles folder lists as empty.
 */
export function projectView(rootReal: string): ProjectView {
  return { ...folderView(rootReal), above: () => foldersAbove(rootReal).map(folderView) };
}
