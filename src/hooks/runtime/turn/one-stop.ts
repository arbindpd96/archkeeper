import { type Answer, type HookInput, noAnswer, sessionOf, stopAnswer } from '../io.js';
import { type HookContext, outcomeOf } from '../launch.js';
import { memoryStop } from '../memory/memory-stop.js';
import { waitForNotes } from '../proof/noting.js';
import { proofAnswer } from '../proof/proof-stop.js';
import { lookAt } from '../proof/work-change.js';
import { blocksOf, readMemory } from '../stop/memory.js';
import { NOT_DONE, stopCheck } from '../stop/stop-check.js';
import { lateGit } from './late-git.js';
import { forgetWrite, mayHaveWritten } from './who-wrote.js';

const isText = (value: unknown): value is string => typeof value === 'string';

// One reason stands as it is; several are numbered, so that Claude answers each.
function numbered(reasons: readonly string[]): string | undefined {
  return reasons.length < 2
    ? reasons[0]
    : reasons.map((reason, at) => `(${String(at + 1)}) ${reason}`).join(' ');
}

const joined = (texts: readonly string[], by: string): string | undefined =>
  texts.length > 0 ? texts.join(by) : undefined;

function together(answers: readonly Answer[]): Answer {
  const done = answers.filter((answer) => answer.kind === 'done');
  const reasons = done.map(({ output }) => output?.reason).filter(isText);
  const lines = done.map(({ output }) => output?.systemMessage).filter(isText);
  const notes = done.map(({ note }) => note).filter(isText);
  return stopAnswer(numbered(reasons), joined(lines, '\n'), joined(notes, '; '));
}

function toldBy(tests: Answer): { readonly haveTold: boolean; readonly haveFailed: boolean } {
  const told = tests.kind === 'done' ? tests.output?.systemMessage : undefined;
  return { haveTold: isText(told), haveFailed: isText(told) && told.includes(NOT_DONE) };
}

/**
 * The one step at the end of a turn. A failed test run is the whole message, since proof and notes are about work that
 * is done. Else both speak in one message, proof first. A session that wrote nothing since proof last asked about its
 * work, or found it checked, is asked for neither a check nor notes. `modules` names the parts that are on.
 */
export function oneStop(input: HookInput, started: HookContext, modules: readonly string[]): Answer {
  // The test check and proof both read the list of runs, which the last command's note may still be on its way to.
  waitForNotes(started.projectDir);
  const look = lookAt(started.projectDir);
  const context = { ...started, look };
  const tests = modules.includes('stop-check') ? stopCheck.answer(input, context) : noAnswer();
  if (outcomeOf(tests) === 'block') return tests;
  const session = sessionOf(input.payload);
  const hasWritten = mayHaveWritten(context.projectDir, session);
  // Where the tests sent Claude back, nobody asked for the notes yet, so the next turn still has to.
  const settle = (): void => {
    if (blocksOf(readMemory(context.projectDir), session) === 0) forgetWrite(context.projectDir, session);
  };
  if (!modules.includes('proof')) settle();
  // The notes are asked for first, so that proof knows whether the turn goes on.
  const notes =
    hasWritten && modules.includes('feature-memory') ? memoryStop.answer(input, context) : noAnswer();
  const others = { ...toldBy(tests), goOn: outcomeOf(notes) === 'block', hasWritten, settle };
  const proof = modules.includes('proof') ? proofAnswer(input, context, others) : noAnswer();
  const late = hasWritten && look.isLate() ? lateGit(context.projectDir, session) : noAnswer();
  return together([tests, proof, notes, late]);
}
