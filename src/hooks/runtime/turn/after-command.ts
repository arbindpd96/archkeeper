import { BRAND } from '../../../core/brand.js';
import { type Answer, type HookInput, noAnswer } from '../io.js';
import type { HookContext } from '../launch.js';
import { noteAfter } from '../proof/check-note.js';
import { readLedger, type Run } from '../proof/ledger.js';
import { REWIND } from '../stop/rewind.js';

const TOO_OFTEN = 3;
const STOP_CHANGING =
  'this check has now failed three times with the same error. Stop changing code. Tell the user what you tried and what you think is wrong, and ask how to go on: at most three lines, and nothing more.';

function sameInARow(runs: readonly Run[], { id, kind, session, signature }: Run): number {
  const own = runs.filter((run) => run.id === id && run.kind === kind && run.session === session);
  const other = own.findLastIndex((run) => run.ok !== false || run.signature !== signature);
  return own.length - 1 - other;
}

/**
 * After a shell command: notes the checks that ran. At the third same failure in a row Claude is told to stop trying,
 * and the person how to go back.
 */
export function afterCommand(input: HookInput, context: HookContext): Answer {
  const { runs, problem: note } = noteAfter(input, context);
  const failed = runs.filter((run) => run.ok === false);
  const noted = failed.length > 0 ? (readLedger(context.projectDir)?.runs ?? []) : [];
  if (!failed.some((run) => sameInARow(noted, run) === TOO_OFTEN)) return noAnswer(note);
  const hookEventName = input.payload.hook_event_name;
  return {
    kind: 'done',
    note,
    output: {
      hookSpecificOutput: { hookEventName, additionalContext: `${BRAND.displayName}: ${STOP_CHANGING}` },
      systemMessage: `${BRAND.displayName}: the same check failed three times with the same error. ${REWIND}`,
    },
  };
}
