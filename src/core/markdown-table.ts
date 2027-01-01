import type { Brand } from './brand.js';
import { findSecret } from './secrets.js';
import { unsafeValue } from './template.js';
import { UNPRINTABLE } from './text.js';

// Prettier counts every character below U+1100 as one column but a combining diacritic, which takes none; the East
// Asian wide and fullwidth characters and the emoji it counts as two columns all lie at U+1100 and above.
const MEASURED = /^[\u0020-\u007e\u00a0-\u10ff]*$/u;
const COMBINING = /[\u0300-\u036f]/gu;
const MIN_WIDTH = 3;
// A name, condition or target past 100 characters reads as prose, not an identifier, in the map Claude checks.
const MAX_NAME = 100;
/**
 * A backtick ends the code span a name sits in and a bar splits its table row; a comment delimiter would let render's
 * import check, which cuts HTML comments first, read two names as one word. `--!>` goes too, as browsers end a
 * comment there; Claude Code ends one only at `-->`, and withoutComments must keep to that.
 */
const BREAKS_QUOTED_NAME = /[`|]|<!--|--!?>/;
const UNPRINTABLE_CHARACTER = new RegExp(`[${UNPRINTABLE}]`, 'u');

/**
 * Whether the names a line quotes are short and plain, and the line passes what render checks: no control character,
 * block marker or refused `@` import in a value, and no likely secret in the file.
 */
export function writable(names: readonly string[], line: string, brand: Brand): boolean {
  const plain = names.every(
    (name) => name.length <= MAX_NAME && !BREAKS_QUOTED_NAME.test(name) && !UNPRINTABLE_CHARACTER.test(name),
  );
  return plain && unsafeValue({ line }, brand) === undefined && findSecret(line) === undefined;
}

/**
 * Whether the kit measures text in a table cell as Prettier does: printable characters below U+1100 only, so a
 * name from the project with any other character is left out of a table the kit writes.
 */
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
 * A Markdown table as Prettier prints it with its default options, the first row its header: each column as wide
 * as its widest cell and at least 3, each cell padded with spaces after its text, and a delimiter row of dashes.
 * The widths are Prettier's for text that {@link measuredAsPrettier} accepts, and for the kit's own `…`.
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
