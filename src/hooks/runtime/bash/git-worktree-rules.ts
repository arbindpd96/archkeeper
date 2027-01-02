import type { Command } from '../shell/commands.js';
import { hasExpansion } from '../shell/syntax.js';
import { forces, hasLong, isSet, type ParsedOptions } from './cli-options.js';
import { anchored } from './dangerous-paths.js';
import type { JudgeContext } from './judge-context.js';

// The first operand may be a branch, except with `--ours` (`-2`) or `--theirs` (`-3`), which only go with paths.
function hasPathOperand(options: ParsedOptions): boolean {
  const takesOneSide = isSet(options, '2', '--ours', 4) || isSet(options, '3', '--theirs', 4);
  return options.operands.length > (takesOneSide ? 0 : 1);
}

// Everything after `--`, a file of paths, or an array, which may hold several.
function listsPaths(options: ParsedOptions): boolean {
  if (options.afterDashes.length > 0) return true;
  return hasLong(options, '--pathspec-from-file', 6) || options.operands.some((word) => word.includes('[@]'));
}

/** Tells whether `git checkout` discards edits: when forced, or naming paths as `git checkout <rev> <file>` does. */
export function checkoutDiscards(
  options: ParsedOptions,
  _command: Command,
  { exists, paths }: JudgeContext,
  folder: string,
): boolean {
  const createsBranch = isSet(options, 'bB', '--orphan');
  const { operands } = options;
  // Without `-C` too, since a variable may name its folder.
  const start = anchored(folder, paths);
  const isExistingPath = (operand: string): boolean =>
    !hasExpansion(operand) &&
    (paths.cwds ?? ['']).some((cwd) => exists(cwd, start, operand) || exists(cwd, operand));
  const namesPaths = !createsBranch && (hasPathOperand(options) || operands.some(isExistingPath));
  return forces(options) || operands.includes('.') || namesPaths || listsPaths(options);
}

/** Tells whether `git restore` discards edits in the working tree: always, but for restoring the index alone. */
export function restoreDiscards(options: ParsedOptions): boolean {
  return !isSet(options, 'S', '--staged', 5) || isSet(options, 'W', '--worktree', 4);
}

/** Tells whether `git switch` loses work: when it discards changes or recreates a branch. */
export function switchDiscards(options: ParsedOptions): boolean {
  const discards = forces(options) || hasLong(options, '--discard-changes', 4);
  return discards || isSet(options, 'C', '--force-create', 9);
}

/** Tells whether `git branch` loses a branch's commits: by force-deleting it, or moving or copying over it. */
export function branchDiscards(options: ParsedOptions): boolean {
  return isSet(options, 'DfMC', '--force');
}
