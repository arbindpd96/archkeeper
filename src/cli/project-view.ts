import { readdirSync } from 'node:fs';
import path from 'node:path';
import type { ProjectView } from '../core/stack-profile.js';
import { compareText } from '../core/text.js';
import { confinedPath, lstatOrUndefined, readConfined } from './project-files.js';

const SOURCE = 'read to detect the stack';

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
 * The project at `rootReal` as stack detection reads it: confined, in a fixed order and never through a symlink.
 * So a `.claude` linked to a dotfiles folder lists as empty.
 */
export function projectView(rootReal: string): ProjectView {
  return { ...folderView(rootReal), above: () => foldersAbove(rootReal).map(folderView) };
}
