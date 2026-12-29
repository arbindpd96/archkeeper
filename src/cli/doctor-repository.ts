import { homedir } from 'node:os';
import path from 'node:path';
import { repositoryRoot, trustedPath } from '../hooks/runtime/git.js';
import { isInside, realOrUndefined } from '../hooks/runtime/project.js';
import { findProgram } from '../hooks/runtime/tools.js';

/**
 * The outermost repository around a folder, such as the one that holds a submodule, whose programs doctor starts no
 * more than the project's own. One that holds the home folder, as for dotfiles, is the user's, and so are the programs
 * in it: it counts only when no other is nearer.
 */
export function outerRepository(folder: string): string | undefined {
  const own = repositoryRoot(folder);
  const above = own === undefined ? undefined : repositoryRoot(path.dirname(own));
  if (above === undefined || isInside(above, realOrUndefined(homedir()) ?? homedir())) return own;
  return outerRepository(above);
}

/** Whether the git the hooks' runner finds for a project is one that a repository around the project's own holds. */
export function isOuterGit(rootReal: string): boolean {
  const own = repositoryRoot(rootReal);
  const outer = outerRepository(rootReal);
  if (own === undefined || outer === undefined || outer === own) return false;
  const git = findProgram('git', own, trustedPath(own));
  return git !== undefined && isInside(outer, realOrUndefined(git) ?? git);
}
