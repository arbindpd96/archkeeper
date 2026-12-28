import { BRAND } from '../brand.js';

/** One place where the user and the kit changed the same lines, as LF-free lines of each side. */
export interface Conflict {
  readonly yours: readonly string[];
  readonly base: readonly string[];
  readonly kit: readonly string[];
}

const MARKER_LINE = /^(?:<{7}|\|{7}|={7}|>{7})(?: |$)/;

/** True for a line that reads as a conflict marker, so a conflict written near it could not be told apart from it. */
export function isConflictMarker(line: string): boolean {
  return MARKER_LINE.test(line);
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
