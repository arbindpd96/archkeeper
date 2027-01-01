import type { Arm } from './types.js';

/** One session's place in a start. */
export interface Slot<Task> {
  readonly scenario: Task;
  readonly arm: Arm;
  readonly run: number;
}

/**
 * Lists the sessions of a start in the order they are held, in pairs of both arms, so that a stop leaves the arms even.
 * The verdict checks a results file against this order.
 */
export function pairsOf<Task>(scenarios: readonly Task[], runs: number): Slot<Task>[][] {
  return Array.from({ length: runs }, (_, index) => index + 1).flatMap((run) => {
    // The second arm can read what the first put in the prompt cache, so always the same one would look cheaper.
    const arms: readonly Arm[] = run % 2 === 1 ? ['with', 'without'] : ['without', 'with'];
    return scenarios.map((scenario) => arms.map((arm) => ({ scenario, arm, run })));
  });
}
