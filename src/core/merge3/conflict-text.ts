import { BRAND } from '../brand.js';

/** One place where the user and the kit changed the same lines: the lines of each side, without line endings. */
export interface Conflict {
  readonly yours: readonly string[];
  readonly base: readonly string[];
  readonly kit: readonly string[];
}

const MARKER_LINE = /^(?:<{7}|\|{7}|={7}|>{7})(?: |$)/;
const OPENING_LINE = /^<{7}(?: |$)/;
const CLOSING_LINE = /^>{7}(?: |$)/;

/** True for a line that reads as a conflict marker, so a conflict written near it could not be told apart from it. */
export function isConflictMarker(line: string): boolean {
  return MARKER_LINE.test(line);
}

/** Counts the whole conflicts a text holds, each from its opening to its closing marker, whoever wrote them. */
export function countWrittenConflicts(lines: readonly string[]): number {
  let open = false;
  let count = 0;
  for (const line of lines) {
    if (OPENING_LINE.test(line)) open = true;
    if (!open || !CLOSING_LINE.test(line)) continue;
    open = false;
    count += 1;
  }
  return count;
}

/**
 * The lines a conflict is written as: git's diff3 style, with the base inline (ADR-0014). This is the only place
 * that decides the markers and the labels users see.
 */
export function conflictLines(conflict: Conflict, kitVersion: string): string[] {
  return [
    '<<<<<<< yours',
    ...conflict.yours,
    '||||||| base',
    ...conflict.base,
    '=======',
    ...conflict.kit,
    `>>>>>>> ${BRAND.displayName}@${kitVersion}`,
  ];
}
