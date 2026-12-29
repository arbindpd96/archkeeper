import { BRAND } from '../brand.js';

/** One place where the user and the kit changed the same lines: the lines of each side, without line endings. */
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

/** What the kit's side of a conflict is called wherever users see one: the kit and its version. */
export function kitLabel(kitVersion: string): string {
  return `${BRAND.displayName}@${kitVersion}`;
}

const YOURS = '<<<<<<< yours';
const BASE = '||||||| base';
const kitMarker = (kitVersion: string): string => `>>>>>>> ${kitLabel(kitVersion)}`;

/**
 * The lines a conflict is written as: git's diff3 style, with the base inline (ADR-0014). This file is the only place
 * that decides the markers and the labels users see.
 */
export function conflictLines(conflict: Conflict, kitVersion: string): string[] {
  return [
    YOURS,
    ...conflict.yours,
    BASE,
    ...conflict.base,
    '=======',
    ...conflict.kit,
    kitMarker(kitVersion),
  ];
}

/** Whether a line is a marker with a label of {@link conflictLines}; `=======` has none, and may underline a heading. */
export function isUpdateMarker(line: string): boolean {
  return line === YOURS || line === BASE || line.startsWith(kitMarker(''));
}
