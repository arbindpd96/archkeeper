import { type Answer, type HookInput, noAnswer } from '../io.js';
import type { HookContext, HookModule, Sample } from '../launch.js';
import { memoryStop } from '../memory/memory-stop.js';
import { stopCheck } from '../stop/stop-check.js';
import { afterCommand } from './after-command.js';
import { oneStop } from './one-stop.js';
import { LOCK, lockedModules } from './parts.js';

const AFTER_COMMAND: readonly unknown[] = ['PostToolUse', 'PostToolUseFailure'];

// The parts give their notes without a name, since the person's settings know only this hook.
function answer(input: HookInput, context: HookContext): Answer {
  const given = answerOf(input, context);
  return given.kind === 'done' && given.note !== undefined
    ? { ...given, note: `turn-checks: ${given.note}` }
    : given;
}

function answerOf(input: HookInput, context: HookContext): Answer {
  if (input.problem !== undefined) return noAnswer(`${input.problem}, so it did nothing`);
  const modules = lockedModules(context.projectDir);
  if (modules === undefined) return noAnswer(`could not read ${LOCK}, so it did nothing`);
  const event = input.payload.hook_event_name;
  if (event === 'Stop') return oneStop(input, context, modules);
  return modules.includes('proof') && AFTER_COMMAND.includes(event)
    ? afterCommand(input, context)
    : noAnswer();
}

const INSTALLED = { [LOCK]: '{"modules":["feature-memory","proof","stop-check"]}' };
const SAMPLES: readonly Sample[] = [
  ...[...stopCheck.samples, ...memoryStop.samples].map((sample) => ({
    ...sample,
    payload: { hook_event_name: 'Stop', ...sample.payload },
    files: { ...INSTALLED, ...sample.files },
  })),
  {
    name: 'a failed test, noted without a word',
    payload: {
      hook_event_name: 'PostToolUseFailure',
      tool_name: 'Bash',
      tool_input: { command: 'npm test' },
      error: '1 failed',
    },
    expect: 'allow',
    files: INSTALLED,
  },
];

/**
 * turn: notes which checks ran after each shell command, and takes the one step at the end of a turn.
 * There tests, proof and notes speak in one message. A part whose module the lock does not name says nothing.
 */
export const turn: HookModule = { answer, samples: SAMPLES };
