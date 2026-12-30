import type { Node } from 'jsonc-parser';
import type { Work } from './misread.js';

/** A text to take slices from, and what counts the work of it. */
export interface Source {
  readonly text: string;
  readonly work: Work;
}

/** A part of a text and what replaces it. */
export interface Edit {
  readonly from: number;
  readonly to: number;
  readonly text: string;
}

// No one indents deeper. Without an end, a file on one long line would be searched to its start for each token, and
// a long indentation would come again on each line of an export.
const MAX_INDENT = 200;

/** The text with every edit made; no two may overlap. */
export function edited(text: string, edits: readonly Edit[]): string {
  let at = 0;
  const parts = [...edits]
    .sort((left, right) => left.from - right.from || left.to - right.to)
    .map((edit) => {
      const part = text.slice(at, edit.from) + edit.text;
      at = edit.to;
      return part;
    });
  return parts.join('') + text.slice(at);
}

function lineBefore(text: string, offset: number): string {
  const near = text.slice(Math.max(0, offset - MAX_INDENT), offset);
  return near.slice(near.lastIndexOf('\n') + 1);
}

/** The white space that starts the line an offset is on. */
export function indentAt(text: string, offset: number): string {
  return /^[ \t]*/.exec(lineBefore(text, offset))?.[0] ?? '';
}

/** What goes between a member of an object and the next: a new line where the member starts one, else a space. */
export function separatorAfter(text: string, { offset }: Node): string {
  const before = lineBefore(text, offset);
  return offset > before.length && before.trim() === '' ? `,\n${before}` : ', ';
}

/**
 * The text of a node, with edits made to it, and its further lines moved to another indentation. JSON strings hold no
 * line break, so white space at the start of a line is never part of a value.
 */
export function sliceOf(
  { text, work }: Source,
  { offset, length }: Node,
  indent: string,
  edits: readonly Edit[] = [],
): string {
  const own = indentAt(text, offset);
  const moved = edits.map((edit) => ({ ...edit, from: edit.from - offset, to: edit.to - offset }));
  const [first = '', ...rest] = edited(text.slice(offset, offset + length), moved).split('\n');
  // Millions of blank lines with a long indentation each would not fit in one string.
  work.spend(rest.length * indent.length);
  return [first, ...rest.map((line) => indent + line.slice(line.startsWith(own) ? own.length : 0))].join(
    '\n',
  );
}
