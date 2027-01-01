import { isPackageFolder } from '../../../core/package-folder.js';
import type { Command } from '../shell/commands.js';
import { isAssignment, wordList } from '../shell/syntax.js';
import { resolveFolder } from './dangerous-paths.js';
import { EXPORTERS } from './git-config.js';
import type { JudgeContext } from './judge-context.js';
import { maySwapProgram } from './search-pattern.js';
import { ask, type Verdict } from './verdicts.js';

const UNCONFIRMED = ask('This check was confirmed only for its folders, without xargs or a variable.');

const SETTERS: ReadonlySet<string> = new Set([...EXPORTERS, ...wordList('source . emulate read')]);
// Variables that npm, node, python or `cd` read.
const SETTINGS =
  /^(?:HOME|PWD|CDPATH|cdpath|CLAUDE_PROJECT_DIR|(?:NODE_|PYT(?:HON|EST))\w+|[nN][pP][mM]_\w+)$/;
// Python projects start nearly every line with it, so its usual relative paths are trusted unread.
const ACTIVATES = /^(?:source|\.) (?:\.?venv|env)\/bin\/activate$/;
const SETS_FOLDER = /^(?:cd|chdir|pushd|set|setopt)$/;
const NOT_AS_WRITTEN = /^-\w*p|^(?:-\w*o)?(?:physical|chase_*(?:links|dots))$|\\/i;

// A variable, a function or an alias set anywhere on the line may change what the check runs, or where.
function mayChangeCheck(command: Command): boolean {
  const words = command.raw.words.map(({ text }) => text);
  const has = (pattern: RegExp): boolean => words.some((word) => pattern.test(word));
  return (
    command.wrappers.includes('xargs') ||
    (SETTERS.has(command.program) && !ACTIVATES.test(words.join(' '))) ||
    words.some(isAssignment) ||
    has(SETTINGS) ||
    (has(SETS_FOLDER) && has(NOT_AS_WRITTEN)) ||
    maySwapProgram(command)
  );
}

/**
 * Judges the check commands an allow rule lets run unasked (ADR-0023, limits 7 and 8).
 * `paths` holds every folder the line may reach, since a loop can run a command again after a later `cd`.
 */
export function checksVerdict(
  commands: readonly Command[],
  { options, paths }: JudgeContext,
): Verdict | null {
  const folders = ['.', ...options.checkFolders.filter(isPackageFolder)].map((folder) =>
    resolveFolder(folder, paths.project, paths),
  );
  const inside = paths.cwds?.every((cwd) => folders.includes(resolveFolder('.', cwd, paths)));
  if (inside && !commands.some(mayChangeCheck)) return null;
  const checks = new Set(options.checkCommands.map((entry) => wordList(entry).join(' ')));
  const asks = commands.some(({ raw, programIndex }) => {
    const words = raw.words.slice(programIndex).map(({ text }) => text);
    return checks.has(words.join(' '));
  });
  return asks ? UNCONFIRMED : null;
}
