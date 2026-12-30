import type { Command } from '../shell/commands.js';
import { wordList } from '../shell/syntax.js';
import { resolveFolder } from './dangerous-paths.js';
import type { JudgeContext } from './judge-context.js';
import { ask, type Verdict } from './verdicts.js';

const UNCONFIRMED = ask('This check was confirmed only for its folders, without xargs or a variable.');

/**
 * Judges the check commands an allow rule lets run unasked (ADR-0023, limits 7 and 8). `paths` holds every folder
 * the line may reach, since a loop can run a command again after a later `cd`.
 */
export function checksVerdict(
  commands: readonly Command[],
  { options, paths }: JudgeContext,
): Verdict | null {
  const folders = ['.', ...options.checkFolders].map((folder) => resolveFolder(folder, paths.project, paths));
  const inside = paths.cwds?.every((cwd) => folders.includes(resolveFolder('.', cwd, paths)));
  const asks = commands.some(({ raw, programIndex, wrappers, assignments }) => {
    if (inside && assignments.length === 0 && !wrappers.includes('xargs')) return false;
    const words = raw.words.slice(programIndex).map(({ text }) => text);
    return options.checkCommands.some((entry) => wordList(entry).join(' ') === words.join(' '));
  });
  return asks ? UNCONFIRMED : null;
}
