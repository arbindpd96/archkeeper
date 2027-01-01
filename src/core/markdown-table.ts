import type { Brand } from './brand.js';
import { findSecret } from './secrets.js';
import { unsafeValue } from './template.js';
import { UNPRINTABLE } from './text.js';

// Below U+1100 Prettier counts every character as one column, and a combining diacritic as none. The characters it
// counts as two columns all lie above.
const MEASURED = /^[\u0020-\u007e\u00a0-\u10ff]*$/u;
const COMBINING = /[\u0300-\u036f]/gu;
const MIN_WIDTH = 3;
// A longer name reads as prose, not as an identifier, and Claude reads the tables.
const MAX_NAME = 100;
/**
 * What ends the code span or the table row a name sits in, or delimits an HTML comment.
 * The import check cuts comments out first, so a delimiter could make one word of two names.
 */
const BREAKS_QUOTED_NAME = /[`|]|<!--|--!?>/;
const UNPRINTABLE_CHARACTER = new RegExp(`[${UNPRINTABLE}]`, 'u');

/** Whether the names a line quotes are short and plain, and the line passes everything that render checks. */
export function writable(names: readonly string[], line: string, brand: Brand): boolean {
  const plain = names.every(
    (name) => name.length <= MAX_NAME && !BREAKS_QUOTED_NAME.test(name) && !UNPRINTABLE_CHARACTER.test(name),
  );
  return plain && unsafeValue({ line }, brand) === undefined && findSecret(line) === undefined;
}

/** Whether the kit knows how wide Prettier takes this text to be; a name with any other character stays out of a table. */
export function measuredAsPrettier(text: string): boolean {
  return MEASURED.test(text);
}

// Text below U+1100 has no surrogate pairs, so its code units are its code points.
function width(text: string): number {
  return text.replace(COMBINING, '').length;
}

function padded(text: string, size: number): string {
  return text + ' '.repeat(Math.max(0, size - width(text)));
}

/**
 * A Markdown table as Prettier prints it, with the first row as its header.
 * It is only right for text that {@link measuredAsPrettier} accepts, and for the kit's own `…`.
 */
export function markdownTable(rows: readonly (readonly string[])[]): string[] {
  const columns = Math.max(0, ...rows.map((row) => row.length));
  const widths = Array.from({ length: columns }, (_, column) =>
    Math.max(MIN_WIDTH, ...rows.map((row) => width(row[column] ?? ''))),
  );
  const line = (cells: readonly string[]): string =>
    `| ${widths.map((size, column) => padded(cells[column] ?? '', size)).join(' | ')} |`;
  const [header = [], ...body] = rows;
  return [line(header), line(widths.map((size) => '-'.repeat(size))), ...body.map(line)];
}
