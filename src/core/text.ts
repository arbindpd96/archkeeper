/** Orders strings by UTF-16 code units, the same on every OS and locale, unlike `localeCompare`. */
export function compareText(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/**
 * A regex character-class body (for the `u` flag) of what may erase, move, disguise or hide text where a terminal
 * prints it or Claude reads it: control characters (C0, DEL and C1, so ESC and CSI), line separators, and format
 * characters, among them bidirectional overrides, zero-width characters and the tag characters that spell out text
 * no one sees.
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
  // Built here, not at load, so a hook bundle that never calls this carries no pattern; V8 caches it by its source.
  return text.replace(new RegExp(`(?![\\n\\t])[${UNPRINTABLE}]`, 'gu'), unicodeEscape);
}

/**
 * Quotes a path, key or value read from a file or the lock for a message: JSON quoting with every
 * {@link UNPRINTABLE} character escaped, so a crafted value cannot move, erase or disguise what a terminal prints.
 */
export function quoted(text: string): string {
  return escapeUnprintable(JSON.stringify(text));
}

/** Shows each long run of blanks as a count, so that it cannot push what follows out of sight. */
export function countedBlanks(text: string): string {
  return text.replace(/[\p{Zs}\t]{41,}/gu, (run) => `[${String(run.length)} blanks]`);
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
 * True when a parsed JSON value is a list of commands, each an argument array that names its program first, so an
 * empty command, which names nothing to run, does not count; an empty list does.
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

/** Converts CRLF and CR line endings to LF and ends the text with exactly one LF unless it is empty. */
export function asLfText(text: string): string {
  const lf = toLf(text);
  if (lf === '') return lf;
  return lf.endsWith('\n') ? lf : `${lf}\n`;
}
