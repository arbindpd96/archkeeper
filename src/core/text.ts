/** Orders strings by UTF-16 code units, the same on every OS and locale, unlike `localeCompare`. */
export function compareText(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/**
 * The characters that can erase, move or hide text in a terminal or from a reader, for a `[…]` with the `u` flag.
 * They are control characters, line separators and format characters, such as zero-width ones and text direction marks.
 */
export const UNPRINTABLE = String.raw`\p{Cc}\p{Cf}\u2028\u2029`;

const UNPRINTABLE_CHARACTER = new RegExp(`[${UNPRINTABLE}]`, 'gu');

const unicodeEscape = (character: string): string =>
  `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`;

/** Writes each {@link UNPRINTABLE} character as a JSON `\u` escape, so the text prints as one plain line. */
export function escapeUnprintable(text: string): string {
  return text.replace(UNPRINTABLE_CHARACTER, unicodeEscape);
}

/** {@link escapeUnprintable} for text of many lines: line feeds and tabs stay, every other such character is escaped. */
export function escapeUnprintableKeepingLines(text: string): string {
  // Built here and not at load, so a hook bundle that never calls this carries no pattern.
  return text.replace(new RegExp(`(?![\\n\\t])[${UNPRINTABLE}]`, 'gu'), unicodeEscape);
}

/** A number with the word for one or for many, such as `1 file` or `3 files`. */
export function counted(count: number, one: string, many = `${one}s`): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

/** Quotes a value from a file for a message, so that a crafted one cannot change what a terminal shows. */
export function quoted(text: string): string {
  return escapeUnprintable(JSON.stringify(text));
}

/** Where something was found, as `file:line`, which a terminal makes clickable; empty where it is in no file. */
export function placeOf(found: { readonly file: string | null; readonly line: number | null }): string {
  const { file, line } = found;
  return file === null || line === null ? (file ?? '') : `${file}:${String(line)}`;
}

/**
 * Shows each run of more than `most` blanks as a count, so that it cannot push what follows out of sight.
 * Letters that draw nothing, such as the Hangul fillers and the empty Braille pattern, are blanks too.
 * A format character is not, since {@link quoted} writes it out.
 */
export function countedBlanks(text: string, most = 40): string {
  return text.replace(/(?:(?!\p{Cf})[\p{Zs}\p{Default_Ignorable_Code_Point}\t\u2800])+/gu, (run) =>
    run.length > most ? `[${String(run.length)} blanks]` : run,
  );
}

/** True when a parsed JSON value is an object, not an array or null. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** True when a parsed JSON value is an array whose every item is a string; an empty array counts. */
export function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

/**
 * True when a parsed JSON value is a list of commands, each a list of strings that is not empty.
 * An empty list of commands is one too.
 */
export function isCommandList(value: unknown): value is string[][] {
  return Array.isArray(value) && value.every((item) => isStringList(item) && item.length > 0);
}

/** The text that starts a file with a byte-order mark. */
export const BYTE_ORDER_MARK = String.fromCodePoint(0xfeff);

/** The text without the byte-order mark it may start with. */
export function withoutBom(text: string): string {
  return text.startsWith(BYTE_ORDER_MARK) ? text.slice(BYTE_ORDER_MARK.length) : text;
}

/** Splits off the byte-order mark a text may start with, for an edit of `body` that puts it back: `bom + body`. */
export function splitBom(text: string): { readonly bom: string; readonly body: string } {
  const body = withoutBom(text);
  return { bom: text.slice(0, text.length - body.length), body };
}

/** Converts CRLF and CR line endings to LF and changes nothing else. */
export function toLf(text: string): string {
  return text.replaceAll('\r\n', '\n').replaceAll('\r', '\n');
}

/** An LF text with the given line endings. */
export function withEol(text: string, eol: '\n' | '\r\n'): string {
  return eol === '\n' ? text : text.replaceAll('\n', eol);
}

/** Converts CRLF and CR line endings to LF and ends the text with exactly one LF unless it is empty. */
export function asLfText(text: string): string {
  const lf = toLf(text);
  if (lf === '') return lf;
  return lf.endsWith('\n') ? lf : `${lf}\n`;
}
