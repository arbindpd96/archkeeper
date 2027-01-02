import { BRAND } from '../../../core/brand.js';
import { exactHash } from '../../../core/hash.js';
import { type Answer, noAnswer, systemMessage } from '../io.js';
import { readState, writeState } from '../state.js';

/** Holds the hashes of the last ten sessions whose person was told that git is too slow here. */
const TOLD = 'late-git';

/** Tells the person, once in a session, that a stop was not fully checked, since git did not list what changed. */
export function lateGit(projectDir: string, session: string): Answer {
  const told = (readState(projectDir, TOLD) ?? '').split(' ');
  const own = exactHash(session);
  if (told.includes(own)) return noAnswer();
  // Without the record it would come at every stop.
  return writeState(projectDir, TOLD, [...told.slice(-9), own].join(' ')).written
    ? systemMessage(
        `${BRAND.displayName}: git was too slow to list what changed, so this turn was not fully checked.`,
      )
    : noAnswer('git was too slow, and it could not record saying so');
}
