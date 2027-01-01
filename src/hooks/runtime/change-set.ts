import { exactHash } from '../../core/hash.js';
import { changedFiles, projectStatus } from './git-status.js';
import { readState, writeState } from './state.js';
import { isFeatureWork } from './work-files.js';

/** Where proof-stop keeps the change set it last settled. */
export const PROOF_ASKED = 'proof-stop';
/** Where memory-stop keeps the change set it last asked about. */
export const MEMORY_ASKED = 'memory-stop.json';

/**
 * The change set a proof report covers: a hash of HEAD and the names of the changed work files.
 * Undefined when no such file changed, or before the first commit, when every file is new. Null when git cannot say.
 * Without `untracked` it covers only the files git tracks.
 */
export function proofChangeSet(projectDir: string, untracked = true): string | null | undefined {
  const status = projectStatus(projectDir, untracked);
  if (status === undefined) return null;
  if (status.head === undefined) return undefined;
  const files = changedFiles(status, isFeatureWork);
  // Names and no contents, so editing a file again keeps the set: the hook cannot tell the user's edits from Claude's.
  return files.length === 0 ? undefined : exactHash([status.head, ...files].join('\0'));
}

/**
 * Lets proof-stop and memory-stop ask again after a failed test run.
 * They answer the same stop while the tests still run, so what they settled there is about work that is not done.
 * A record that cannot be cleared costs one question.
 */
export function forgetAsked(projectDir: string): void {
  for (const name of [PROOF_ASKED, MEMORY_ASKED]) {
    if (readState(projectDir, name) !== null) writeState(projectDir, name, '');
  }
}

/**
 * Runs the tests, and adds untracked files they leave behind to the change set proof-stop settled: they are no new work.
 * Nothing joins when a tracked file changed meanwhile: that is someone's edit, so proof-stop asks about it.
 */
export function keepingProof<T>(projectDir: string, run: () => T): T {
  const tracked = proofChangeSet(projectDir, false);
  const before = proofChangeSet(projectDir);
  const result = run();
  const after = proofChangeSet(projectDir);
  const isKept =
    proofChangeSet(projectDir, false) === tracked && readState(projectDir, PROOF_ASKED) === before;
  if (isKept && typeof before === 'string' && typeof after === 'string') {
    writeState(projectDir, PROOF_ASKED, after);
  }
  return result;
}
