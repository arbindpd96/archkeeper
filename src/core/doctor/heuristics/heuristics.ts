import type { CheckContext, Draft } from '../check-context.js';
import { checkCommandHeuristic } from './check-command-heuristic.js';
import { repeatHeuristic } from './repeat-heuristic.js';
import { treeHeuristic } from './tree-heuristic.js';
import { wordingHeuristics } from './wording-heuristics.js';

/**
 * MEM-32 to MEM-37: what the words of the memory files suggest. Each is a note, which never changes the exit code, as
 * a pattern can be wrong about a text. `today` is a date such as `2026-12-29`.
 */
export function heuristicDrafts(context: CheckContext, today: string): Draft[] {
  return [
    ...treeHeuristic(context),
    ...wordingHeuristics(context, today),
    ...checkCommandHeuristic(context),
    ...repeatHeuristic(context),
  ];
}
