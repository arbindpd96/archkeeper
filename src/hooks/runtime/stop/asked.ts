import { proofChangeSet } from '../proof/change-set.js';
import { readState, writeState } from '../state.js';

/** Where proof-stop keeps the change set it last settled. */
export const PROOF_ASKED = 'proof-stop';
/** Where memory-stop keeps the change set it last asked about. */
export const MEMORY_ASKED = 'memory-stop.json';

/**
 * Lets proof-stop and memory-stop ask again after a failed test run. They answer the same stop while the tests still
 * run, so what they settled there is about work that is not done. A record that cannot be cleared costs one question.
 */
export function forgetAsked(projectDir: string): void {
  for (const name of [PROOF_ASKED, MEMORY_ASKED]) {
    if (readState(projectDir, name) !== null) writeState(projectDir, name, '');
  }
}

/** Runs the tests; files they leave behind join the change set proof-stop settled, since they are no new work. */
export function keepingProof<T>(projectDir: string, run: () => T): T {
  const before = proofChangeSet(projectDir);
  const result = run();
  if (typeof before === 'string' && readState(projectDir, PROOF_ASKED) === before) {
    const after = proofChangeSet(projectDir);
    if (typeof after === 'string') writeState(projectDir, PROOF_ASKED, after);
  }
  return result;
}
