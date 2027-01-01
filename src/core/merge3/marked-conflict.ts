import { toLf, withoutBom } from '../text.js';
import { exampleTest } from './conflict-example.js';
import { GIT_BASE, GIT_END, GIT_OURS, GIT_THEIRS } from './conflict-markers.js';
import { isUpdateMarker } from './conflict-text.js';

/** The marker lines of one conflict, counted from 1; `base` is there only in git's diff3 styles, which update writes. */
export interface MarkedConflict {
  readonly first: number;
  readonly base?: number;
  readonly theirs: number;
  readonly last: number;
}

/** Every whole conflict in a text's lines, from git or from update, examples included. */
export function markedConflicts(lines: readonly string[]): MarkedConflict[] {
  const found: MarkedConflict[] = [];
  let open: Partial<MarkedConflict> = {};
  for (const [index, line] of lines.entries()) {
    const at = index + 1;
    const { first, theirs } = open;
    if (GIT_OURS.test(line)) open = { first: at };
    else if (first === undefined) continue;
    else if (theirs === undefined && GIT_BASE.test(line)) open = { ...open, base: at };
    else if (theirs === undefined && GIT_THEIRS.test(line)) open = { ...open, theirs: at };
    else if (theirs !== undefined && GIT_END.test(line)) {
      found.push({ ...open, first, theirs, last: at });
      open = {};
    }
  }
  return found;
}

/** Names the lines between two marker lines. */
export function linesBetween(first: number, last: number): string {
  if (last - first < 2) return 'nothing';
  return last - first === 2 ? `line ${String(first + 1)}` : `lines ${String(first + 1)}-${String(last - 1)}`;
}

/** How {@link conflictProblem} starts, by which a report finds it among a plan's reasons. */
export const CONFLICT_LEFT = 'an unresolved conflict is left in';

/** Says where a conflict is left and which lines are whose, in the words update and doctor share. */
export function conflictProblem({ first, base, theirs, last }: MarkedConflict, where: string): string {
  return `${CONFLICT_LEFT} ${where} (yours: ${linesBetween(first, base ?? theirs)}, theirs: ${linesBetween(theirs, last)})`;
}

/** The first conflict in a text that git left, neither one that update wrote nor an example in a code block. */
export function gitConflict(written: string): MarkedConflict | undefined {
  const text = withoutBom(written);
  const lines = toLf(text).split('\n');
  const found = markedConflicts(lines).filter(({ last }) => !isUpdateMarker(lines[last - 1] ?? ''));
  if (found.length === 0) return undefined;
  const isExample = exampleTest(text);
  return found.find((conflict) => !isExample(conflict));
}
