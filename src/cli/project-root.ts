import { realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { UsageError } from '../core/errors.js';
import { quoted } from '../core/text.js';
import type { CliContext } from './context.js';

/** Whether a folder is there: not for a missing path or one through a file; any other failure, such as EACCES, throws. */
export function isFolder(absolute: string): boolean {
  try {
    return statSync(absolute).isDirectory();
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code === 'ENOENT' || code === 'ENOTDIR') return false;
    throw error;
  }
}

function realFolder(folder: string): string | undefined {
  return isFolder(folder) ? realpathSync.native(folder) : undefined;
}

/**
 * Why a folder is no project of its own, or undefined when it can be one. CLAUDE.md in the home folder or a file system
 * root loads in every project below it, ~/.claude/CLAUDE.md in every project of the user, and the settings later modules
 * write would merge into the user's own ~/.claude/settings.json.
 */
export function sharedRootProblem(rootReal: string, home: string): string | undefined {
  if (rootReal === path.parse(rootReal).root) return 'is a file system root, above every project';
  if (rootReal === realFolder(home)) return 'is your home folder, above every project of yours';
  return rootReal === realFolder(path.join(home, '.claude'))
    ? 'is your Claude Code user folder, whose CLAUDE.md loads in every project of yours'
    : undefined;
}

function refuseRoot(root: string, problem: string, hint: string): never {
  throw new UsageError({ file: quoted(root), location: '', problem, hint });
}

/**
 * The project folder `command` runs in, `--cwd` resolved against the CLI's folder, and its real path. A path that is
 * not a folder, a file system root, the home folder and the Claude Code user folder are refused with UsageError and
 * `hint`.
 */
export function projectRoot(
  context: Pick<CliContext, 'cwd' | 'home'>,
  cwd: string | undefined,
  command: string,
  hint = `pass --cwd an existing project folder, or run ${command} inside one`,
): [root: string, rootReal: string] {
  const root = path.resolve(context.cwd, cwd ?? '.');
  if (!isFolder(root)) refuseRoot(root, 'is not a folder', hint);
  const rootReal = realpathSync.native(root);
  const problem = sharedRootProblem(rootReal, context.home);
  if (problem !== undefined) refuseRoot(root, problem, hint);
  return [root, rootReal];
}
