import { type Answer, type HookInput, noAnswer } from '../io.js';
import { type HookContext, outcomeOf } from '../launch.js';
import { memoryStop } from '../memory/memory-stop.js';
import { waitForNotes } from '../proof/noting.js';
import { proofAnswer } from '../proof/proof-stop.js';
import { stopCheck } from '../stop/stop-check.js';

const isText = (value: unknown): value is string => typeof value === 'string';

// One reason stands as it is; several are numbered, so that Claude answers each.
function numbered(reasons: readonly string[]): string {
  return reasons.length === 1
    ? (reasons[0] ?? '')
    : reasons.map((reason, at) => `(${String(at + 1)}) ${reason}`).join(' ');
}

function together(answers: readonly Answer[]): Answer {
  const done = answers.filter((answer) => answer.kind === 'done');
  const reasons = done.map(({ output }) => output?.reason).filter(isText);
  const lines = done.map(({ output }) => output?.systemMessage).filter(isText);
  const notes = done.map(({ note }) => note).filter(isText);
  const note = notes.length > 0 ? notes.join('; ') : undefined;
  if (reasons.length + lines.length === 0) return noAnswer(note);
  const back = reasons.length > 0 ? { decision: 'block', reason: numbered(reasons) } : {};
  const told = lines.length > 0 ? { systemMessage: lines.join('\n') } : {};
  return { kind: 'done', note, output: { ...back, ...told } };
}

/**
 * The one step at the end of a turn. A failed test run is the whole message, since proof and notes are about work that
 * is done. Else both speak in one message, proof first. `modules` names the parts that are on.
 */
export function oneStop(input: HookInput, context: HookContext, modules: readonly string[]): Answer {
  // The test check and proof both read the list of runs, which the last command's note may still be on its way to.
  waitForNotes(context.projectDir);
  const tests = modules.includes('stop-check') ? stopCheck.answer(input, context) : noAnswer();
  if (outcomeOf(tests) === 'block') return tests;
  const haveTold = tests.kind === 'done' && isText(tests.output?.systemMessage);
  // The notes are asked for first, so that proof knows whether the turn goes on.
  const notes = modules.includes('feature-memory') ? memoryStop.answer(input, context) : noAnswer();
  const others = { haveTold, goOn: outcomeOf(notes) === 'block' };
  return together([
    tests,
    modules.includes('proof') ? proofAnswer(input, context, others) : noAnswer(),
    notes,
  ]);
}
