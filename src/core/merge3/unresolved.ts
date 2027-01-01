import { toLf, withoutBom } from '../text.js';
import { exampleTest, type LineRange } from './conflict-example.js';
import { GIT_END, GIT_OURS } from './conflict-markers.js';
import { isUpdateMarker } from './conflict-text.js';

function wholeConflicts(lines: readonly string[]): LineRange[] {
  const found: LineRange[] = [];
  let first: number | undefined;
  for (const [index, line] of lines.entries()) {
    if (GIT_OURS.test(line)) first = index + 1;
    if (first === undefined || !GIT_END.test(line)) continue;
    found.push({ first, last: index + 1 });
    first = undefined;
  }
  return found;
}

/**
 * The numbers, from 1, of update's marker lines that are left where the user deleted only some of them.
 * `conflicts` holds the whole conflicts, in the order of the text.
 */
export function leftMarkers(lines: readonly string[], conflicts: readonly LineRange[]): number[] {
  let next = 0;
  return lines.flatMap((line, index) => {
    const at = index + 1;
    while ((conflicts[next]?.last ?? Infinity) < at) next += 1;
    const isInside = (conflicts[next]?.first ?? Infinity) <= at;
    return !isInside && isUpdateMarker(line) ? [at] : [];
  });
}

// Each conflict and each marker left of one that is no example, by its text, with how often it is there.
function waiting(written: string): Map<string, number> {
  const text = withoutBom(written);
  const lines = toLf(text).split('\n');
  const whole = wholeConflicts(lines);
  const left = leftMarkers(lines, whole).map((at) => ({ first: at, last: at }));
  const found = new Map<string, number>();
  if (whole.length + left.length === 0) return found;
  const isExample = exampleTest(text);
  for (const conflict of [...whole, ...left]) {
    if (isExample(conflict)) continue;
    const own = lines.slice(conflict.first - 1, conflict.last).join('\n');
    found.set(own, (found.get(own) ?? 0) + 1);
  }
  return found;
}

/**
 * Whether a text holds a conflict of update or git, or a marker left of one, so the file needs the user.
 * An example in a code block does not count, nor does one that the kit's own `kitTexts` hold as often.
 */
export function holdsUnresolvedConflict(text: string, kitTexts: readonly string[]): boolean {
  const found = waiting(text);
  if (found.size === 0) return false;
  const kits = kitTexts.map(waiting);
  return [...found].some(([conflict, count]) => kits.every((kit) => count > (kit.get(conflict) ?? 0)));
}
