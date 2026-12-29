import { BRAND } from '../brand.js';
import { toLf, withoutBom } from '../text.js';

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

// Each whole conflict a text holds, from its opening to its closing marker, with how often it is there.
function writtenConflicts(text: string): Map<string, number> {
  const found = new Map<string, number>();
  let open: string[] | undefined;
  for (const line of toLf(withoutBom(text)).split('\n')) {
    if (OPENING_LINE.test(line)) open = [];
    open?.push(line);
    if (open === undefined || !CLOSING_LINE.test(line)) continue;
    const conflict = open.join('\n');
    found.set(conflict, (found.get(conflict) ?? 0) + 1);
    open = undefined;
  }
  return found;
}

/**
 * Whether a text holds a written conflict, from an earlier update or from git, that the kit did not put there, so the
 * file needs the user. The kit's own text may show one as an example: a conflict that one of `kitTexts` holds word
 * for word, at least as often, does not count.
 */
export function holdsUnresolvedConflict(text: string, kitTexts: readonly string[]): boolean {
  const examples = kitTexts.map(writtenConflicts);
  return [...writtenConflicts(text)].some(([conflict, count]) =>
    examples.every((example) => count > (example.get(conflict) ?? 0)),
  );
}

/** What the kit's side of a conflict is called wherever users see one: the kit and its version. */
export function kitLabel(kitVersion: string): string {
  return `${BRAND.displayName}@${kitVersion}`;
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
    `>>>>>>> ${kitLabel(kitVersion)}`,
  ];
}
