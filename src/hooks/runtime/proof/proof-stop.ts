import { BRAND } from '../../../core/brand.js';
import { type Answer, block, type HookInput, noAnswer, stringField } from '../io.js';
import type { HookContext, HookModule, Sample } from '../launch.js';
import { readState, writeState } from '../state.js';
import { PROOF_ASKED } from '../stop/asked.js';
import { proofChangeSet } from './change-set.js';
import { hasProofReport } from './report.js';

// Holds only the hash of the last change set that was reported or asked about, and nothing after a failed test run.
const STATE = PROOF_ASKED;

// Fixed text: it names no file and quotes no message, since Claude reads a Stop hook's reason as the user's words.
const REASON = `${BRAND.displayName} proof: files changed, so before you stop add the report "What changed:", "What I ran:" (each command and what it showed, or "not run" and why) and "Check it yourself:"; if you changed nothing or are not done, say that instead.`;

// Records the change set as settled, then gives `next`; a set already settled, or one it cannot tell, is let go.
function settle(projectDir: string, next: Answer): Answer {
  const changeSet = proofChangeSet(projectDir);
  if (changeSet === null) {
    return noAnswer('proof-stop: let Claude stop, since git could not say what changed');
  }
  if (changeSet === undefined || readState(projectDir, STATE) === changeSet) return noAnswer();
  if (!writeState(projectDir, STATE, changeSet).written) {
    return noAnswer('proof-stop: let Claude stop, since it could not write its state');
  }
  return next;
}

function answer(input: HookInput, { projectDir }: HookContext): Answer {
  if (input.problem !== undefined) return noAnswer(`proof-stop: ${input.problem}, so it let Claude stop`);
  const message = stringField(input.payload, 'last_assistant_message') ?? '';
  // A report counts while a Stop hook keeps Claude working too, so what that round changed is settled with it.
  if (hasProofReport(message)) return settle(projectDir, noAnswer());
  const mayAsk = input.payload.stop_hook_active === false && message.trim() !== '';
  return mayAsk ? settle(projectDir, block(REASON)) : noAnswer();
}

const DONE = 'Done, everything works.';
const SAMPLES: readonly Sample[] = [
  {
    name: 'a stop while a Stop hook already keeps Claude working',
    payload: { stop_hook_active: true, last_assistant_message: DONE },
    expect: 'allow',
  },
  {
    name: 'a stop with no last message',
    payload: { stop_hook_active: false },
    expect: 'allow',
  },
  {
    name: 'a stop outside a git repository',
    payload: { stop_hook_active: false, last_assistant_message: DONE },
    expect: 'allow',
    files: { 'a.ts': 'x\n' },
  },
];

/**
 * proof-stop: asks Claude once for the proof report when work files differ from HEAD and its last message carries none
 * of the report's labels. A change set is settled once it was reported or asked about. The hook never judges a report,
 * never asks while a Stop hook already keeps Claude working, and lets Claude stop whenever it cannot tell (ADR-0015).
 */
export const proofStop: HookModule = { answer, samples: SAMPLES };
