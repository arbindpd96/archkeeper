// Prettier counts every character below U+1100 as one column but a combining diacritic, which takes none; the East
// Asian wide and fullwidth characters and the emoji it counts as two columns all lie at U+1100 and above.
const MEASURED = /^[\u0020-\u007e\u00a0-\u10ff]*$/u;
const COMBINING = /[\u0300-\u036f]/gu;
const MIN_WIDTH = 3;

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
