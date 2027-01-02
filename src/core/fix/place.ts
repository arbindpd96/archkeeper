import { withEol } from '../text.js';
import type { Draft } from './draft-format.js';
import { crlfToLf, type Placed } from './fix-blocks.js';

// Where an index of the text with LF line ends is in the text itself.
function offsetAt(text: string, index: number): number {
  let offset = index;
  for (let at = text.indexOf('\r\n'); at !== -1 && at < offset; at = text.indexOf('\r\n', at + 2)) {
    offset += 1;
  }
  return offset;
}

/** Where a draft's `old` is in the text, and the text with `new` there; or why not, worded to follow "the draft". */
export function place(text: string, { old, new: added }: Draft): Placed | string {
  const wanted = crlfToLf(old);
  if (wanted === '' && text !== '') return 'has an empty "old", which only an empty file takes';
  const lines = crlfToLf(text);
  const first = lines.indexOf(wanted);
  if (first === -1) return 'has an "old" that is not in the file';
  if (wanted !== '' && lines.includes(wanted, first + 1)) {
    return 'has an "old" that is in the file more than once';
  }
  const start = offsetAt(text, first);
  const end = offsetAt(text, first + wanted.length);
  const replaced = text.slice(start, end);
  const isCrlf = (replaced.includes('\n') ? replaced : text).includes('\r\n');
  // A diff shows no line ends, so the person would not see one of the two forms change.
  if (isCrlf && /(?<!\r)\n/.test(replaced)) return 'changes lines that mix CRLF and LF line ends';
  const written = withEol(crlfToLf(added), isCrlf ? '\r\n' : '\n');
  return { start, end, after: text.slice(0, start) + written + text.slice(end) };
}

/** The text with a draft applied, in the text's own line ends, or undefined where `old` is not in it exactly once. */
export function applied(text: string, draft: Draft): string | undefined {
  const placed = place(text, draft);
  return typeof placed === 'string' ? undefined : placed.after;
}
