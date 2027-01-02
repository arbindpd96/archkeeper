import { lstatSync } from 'node:fs';
import path from 'node:path';
import { projectText } from '../../../system/project.js';

// A path on another computer is left alone, since Windows would sign in there.
// A submodule's `.git` is a file too, also inside a second worktree, but names no folder right under `worktrees`.
const GIT_FOLDER = /^gitdir: (?![\\/]{2}|\s)(.+[\\/]worktrees[\\/][^\\/\r\n]+)\s*$/;
// No branch starts with a dot; git writes `.invalid` where it keeps its branches in tables.
const BRANCH = /^ref: refs\/heads\/([^.\s]\S*)/;
const MAX_BYTES = 1024;

/** The branch of a folder, and whether it is a second worktree. Another `.git` file, as a submodule's, gives neither. */
export interface CheckedOut {
  readonly branch?: string | undefined;
  readonly isSecond: boolean;
}

function firstMatch(folder: string, file: string, pattern: RegExp): string | undefined {
  return pattern.exec(projectText(folder, file, MAX_BYTES, true) ?? '')?.[1];
}

/**
 * What the nearest `.git` says, as the project may be a folder of a larger repository. No git starts for it.
 * In a second worktree `.git` is a file that names the folder with its HEAD.
 */
export function checkedOut(folder: string): CheckedOut {
  const git = lstatSync(path.join(folder, '.git'), { throwIfNoEntry: false });
  const parent = path.dirname(folder);
  if (git === undefined) return parent === folder ? { isSecond: false } : checkedOut(parent);
  const isSecond = git.isFile();
  const named = isSecond ? firstMatch(folder, '.git', GIT_FOLDER) : '.git';
  if (named === undefined || git.isSymbolicLink()) return { isSecond: false };
  return { branch: firstMatch(path.resolve(folder, named), 'HEAD', BRANCH), isSecond };
}
