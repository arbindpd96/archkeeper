import { hookIgnoreSteps } from './hook-ignore-step.js';
import { lintSteps } from './init-lint.js';
import { stopCheckSteps } from './init-stop-check.js';
import type { Planned, Run } from './run.js';
import { designSteps } from './tokens-table.js';

/** The Next steps that init and update share, in the order both print them. */
export function sharedSteps(run: Run, planned: Planned, updating = false): string[] {
  return [
    ...designSteps(run, planned),
    ...lintSteps(run.rootReal, planned),
    ...hookIgnoreSteps(run.rootReal, planned, run.brand),
    ...stopCheckSteps(planned, run.brand, updating),
  ];
}
