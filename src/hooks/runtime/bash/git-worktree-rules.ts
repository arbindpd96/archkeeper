import type { Command } from '../shell/commands.js';
import { hasExpansion } from '../shell/syntax.js';
import { forces, hasLong, isSet, type ParsedOptions } from './cli-options.js';
import type { JudgeContext } from './judge-context.js';
import { DISCARDS_WORK, type Verdict } from './verdicts.js';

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

/** Judges `git checkout`: forcing it, or naming paths as `git checkout <rev> <file>` does, discards edits unasked. */
export function judgeCheckout(
  options: ParsedOptions,
  _command: Command,
  { exists }: JudgeContext,
): Verdict | null {
  const forced = forces(options);
  const createsBranch = options.short.has('b') || options.short.has('B') || options.long.has('--orphan');
  const { operands } = options;
  const isExistingPath = (operand: string): boolean => !hasExpansion(operand) && exists(operand);
  const namesPaths = !createsBranch && (hasPathOperand(options) || operands.some(isExistingPath));
  const discardsPaths = operands.includes('.') || namesPaths || listsPaths(options);
  return forced || discardsPaths ? DISCARDS_WORK : null;
}

/** Judges `git restore`: anything but restoring the index alone discards edits in the working tree. */
export function judgeRestore(options: ParsedOptions): Verdict | null {
  const staged = isSet(options, 'S', '--staged', 5);
  const worktree = isSet(options, 'W', '--worktree', 4);
  return staged && !worktree ? null : DISCARDS_WORK;
}

/** Judges `git switch`: discarding changes or recreating a branch loses work. */
export function judgeSwitch(options: ParsedOptions): Verdict | null {
  const discards = forces(options) || hasLong(options, '--discard-changes', 4);
  const recreates = isSet(options, 'C', '--force-create', 9);
  return discards || recreates ? DISCARDS_WORK : null;
}

/** Judges `git branch`: force-deleting, moving or copying over a branch loses its commits. */
export function judgeBranch(options: ParsedOptions): Verdict | null {
  const forced = [...options.short].some((flag) => 'DfMC'.includes(flag)) || options.long.has('--force');
  return forced ? DISCARDS_WORK : null;
}
