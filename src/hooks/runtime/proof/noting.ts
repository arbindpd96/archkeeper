import { pause } from '../../../system/busy-files.js';
import { GIT_BUDGET_MS } from '../git-status.js';
import { listState, removeState, writeState } from '../state.js';
import { PAUSE_MS } from './ledger.js';

/** Holds one empty file per note that is being written, named after its process. */
const MARKS = 'noting';
/** The longest a note takes: git's own limit, and half a second for the tries to write the list. */
const LONGEST_MS = GIT_BUDGET_MS + 500;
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

type Mark = ReturnType<typeof listState>[number];

const marksIn = (projectDir: string): Mark[] => listState(projectDir, MARKS, MARK_NAME);

// A note that was stopped halfway leaves its mark behind.
// A mark from the future is as old: an archive can bring one, and a clock that is set back leaves one.
const isLeftBehind = ({ savedAt }: Mark): boolean => Math.abs(Date.now() - savedAt) > LONGEST_MS;

/**
 * Waits until no note is being written, and never longer than one can take. Then it removes the marks left behind.
 * It stops at the first that stays, since each of those costs more than half a second of tries.
 */
export function waitForNotes(projectDir: string): void {
  const until = Date.now() + LONGEST_MS;
  while (marksIn(projectDir).some((mark) => !isLeftBehind(mark)) && Date.now() < until) pause(PAUSE_MS);
  for (const { name } of marksIn(projectDir).filter(isLeftBehind)) {
    if (!removeState(projectDir, `${MARKS}/${name}`)) return;
  }
}
