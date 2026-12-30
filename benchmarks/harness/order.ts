import type { Arm } from './types.js';

/** One session's place in a start. */
export interface Slot<Task> {
  readonly scenario: Task;
  readonly arm: Arm;
  readonly run: number;
}

/**
 * The sessions of a start, in the order they are held. The two arms start only together, so a stop leaves them even.
 * The arm that goes first alternates, since the second can read what the first put in the prompt cache and would
 * always look cheaper. The verdict checks a results file against this order.
 */
export function pairsOf<Task>(scenarios: readonly Task[], runs: number): Slot<Task>[][] {
  return Array.from({ length: runs }, (_, index) => index + 1).flatMap((run) => {
    const arms: readonly Arm[] = run % 2 === 1 ? ['with', 'without'] : ['without', 'with'];
    return scenarios.map((scenario) => arms.map((arm) => ({ scenario, arm, run })));
  });
}
