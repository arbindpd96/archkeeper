import type { Command } from '../shell/commands.js';
import { isAssignment, wordList } from '../shell/syntax.js';
import { resolveFolder } from './dangerous-paths.js';
import { EXPORTERS } from './git-config.js';
import type { JudgeContext } from './judge-context.js';
import { maySwapProgram } from './search-pattern.js';
import { ask, type Verdict } from './verdicts.js';

const UNCONFIRMED = ask('This check was confirmed only for its folders, without xargs or a variable.');

const SETTERS: ReadonlySet<string> = new Set([...EXPORTERS, 'source', '.', 'emulate', 'read']);
// Variables that npm, node, python or `cd` read.
const SETTINGS = /^(?:HOME|PWD|CDPATH|CLAUDE_PROJECT_DIR|(?:NODE|npm|PYTHON|PYTEST)_\w+)$/i;
const SETS_FOLDER = /^(?:cd|chdir|pushd|set|setopt)$/;
const NOT_AS_WRITTEN = /^-\w*p|physical|chase|\\/i;

// A variable, a function or an alias set anywhere on the line may change what the check runs, or where.
function mayChangeCheck(command: Command): boolean {
  const words = command.raw.words.map(({ text }) => text);
  return (
    command.wrappers.includes('xargs') ||
    SETTERS.has(command.program) ||
    words.some((word) => isAssignment(word) || SETTINGS.test(word)) ||
    (words.some((word) => SETS_FOLDER.test(word)) && words.some((word) => NOT_AS_WRITTEN.test(word))) ||
    maySwapProgram(command)
  );
}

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
  if (inside && !commands.some(mayChangeCheck)) return null;
  const checks = new Set(options.checkCommands.map((entry) => wordList(entry).join(' ')));
  const asks = commands.some(({ raw, programIndex }) => {
    const words = raw.words.slice(programIndex).map(({ text }) => text);
    return checks.has(words.join(' '));
  });
  return asks ? UNCONFIRMED : null;
}
