import { listState, removeState, writeState } from '../state.js';
import { pause } from './ledger.js';

/** Holds one empty file per note that is being written, named after its process. */
const MARKS = 'noting';
/** The longest a note takes: git's own limit, and the tries to write the list. */
const LONGEST_MS = 3500;
const MARK_NAME = /^\d+$/;

/**
 * Runs `note` with a mark beside it that says a note is being written.
 * The note runs in the background, so the turn could end before its run is in the list.
 */
export function whileNoting<T>(projectDir: string, note: () => T): T {
  const mark = `${MARKS}/${String(process.pid)}`;
  writeState(projectDir, mark, '');
  try {
    return note();
  } finally {
    removeState(projectDir, mark);
  }
}

// A note that was stopped halfway leaves its mark behind. Once it is too old, nobody waits for it again.
// A mark from the future is as old: an archive can bring one, and a clock that is set back leaves one.
function isBeingWritten(projectDir: string): boolean {
  const marks = listState(projectDir, MARKS).filter(({ name }) => MARK_NAME.test(name));
  const old = marks.filter(({ savedAt }) => Math.abs(Date.now() - savedAt) > LONGEST_MS);
  for (const { name } of old) removeState(projectDir, `${MARKS}/${name}`);
  return marks.length > old.length;
}

/** Waits until no note is being written, and never longer than one can take. */
export function waitForNotes(projectDir: string): void {
  const until = Date.now() + LONGEST_MS;
  while (isBeingWritten(projectDir) && Date.now() < until) pause();
}
