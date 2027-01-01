import type { CheckContext, Draft } from '../check-context.js';
import { checkCommandHeuristic } from './check-command-heuristic.js';
import { repeatHeuristic } from './repeat-heuristic.js';
import { treeHeuristic } from './tree-heuristic.js';
import { wordingHeuristics } from './wording-heuristics.js';

/**
 * What the words of the memory files suggest; `today` is a date such as `2026-12-29`.
 * A pattern can be wrong about a text, so each is a note, which never changes the exit code.
 */
export function heuristicDrafts(context: CheckContext, today: string): Draft[] {
  return [
    ...treeHeuristic(context),
    ...wordingHeuristics(context, today),
    ...checkCommandHeuristic(context),
    ...repeatHeuristic(context),
  ];
}
