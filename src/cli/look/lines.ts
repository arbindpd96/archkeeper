import { stripVTControlCharacters } from 'node:util';
import { countedBlanks, escapeUnprintable } from '../../core/text.js';
import { inRole, MARGIN, type Role, type Theme } from './theme.js';

/** A text with a role. */
export interface Toned {
  readonly role: Role;
  readonly text: string;
}

/** What a line says: plain text, or parts of it with a role. A part may come from a project, unescaped. */
export type Content = string | Toned | readonly (string | Toned)[];

type Part = Partial<Toned> & { readonly text: string };
type Word = readonly Part[];

const WIDE =
  /\p{Emoji_Presentation}|[\u1100-\u115f\u2e80-\ua4cf\ua960-\ua97f\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/u;
const ON_TOP_OF_ANOTHER = /(?!\ufe0f)\p{M}/u;

/** Gives a text its role. */
export function toned(role: Role, text: string): Toned {
  return { role, text };
}

/** How many columns a text fills in a terminal, painted or not. */
export function columnsOf(text: string): number {
  let columns = 0;
  for (const character of stripVTControlCharacters(text)) columns += columnsOfOne(character);
  return columns;
}

function columnsOfOne(character: string): number {
  if (ON_TOP_OF_ANOTHER.test(character)) return 0;
  return WIDE.test(character) ? 2 : 1;
}

/** A painted text filled up with spaces to a number of columns. */
export function padded(text: string, columns: number): string {
  return text + ' '.repeat(Math.max(0, columns - columnsOf(text)));
}

const MOST_BLANKS = 8;
const TOO_MANY_MARKS = /(\p{M}{4})\p{M}+/gu;

// Many blanks would start a line with words of the project's choice, and many marks on a letter paint over other lines.
function printable(text: string): string {
  return countedBlanks(escapeUnprintable(text), MOST_BLANKS).replace(TOO_MANY_MARKS, '$1');
}

/** A text of a project on one line, escaped, and cut with a sign when it is too long. */
export function cut(theme: Theme, text: string, columns = theme.width): string {
  const line = printable(text);
  if (columnsOf(line) <= columns) return line;
  return beginningOf(Array.from(line), columns - columnsOf(theme.signs.more)).join('') + theme.signs.more;
}

/** A name of a project on one line, escaped, and cut in its middle, since its end tells names apart as well. */
export function shortened(theme: Theme, name: string, columns: number): string {
  const line = printable(name);
  if (columnsOf(line) <= columns) return line;
  const characters = Array.from(line);
  const room = columns - columnsOf(theme.signs.more);
  const first = beginningOf(characters, Math.ceil(room / 2));
  const last = beginningOf(characters.reverse(), Math.floor(room / 2)).reverse();
  return first.join('') + theme.signs.more + last.join('');
}

function beginningOf(characters: readonly string[], room: number): string[] {
  let used = 0;
  const end = characters.findIndex((character) => {
    used += columnsOf(character);
    return used > room;
  });
  return characters.slice(0, end === -1 ? undefined : end);
}

/**
 * Breaks a text between words into painted lines. A command always stays in one piece: where the window is narrower, the
 * terminal wraps it, and it is still copied as one line.
 */
export function fold(theme: Theme, content: Content): string[] {
  const lines: Word[][] = [[]];
  for (const word of wordsOf(content, theme.width)) {
    const line = lines.at(-1) ?? [];
    if (line.length > 0 && lengthOf([...line, word]) > theme.width) lines.push([word]);
    else line.push(word);
  }
  return lines.map((line) => paintedLine(theme, line));
}

function partsOf(content: Content): Part[] {
  const parts = Array.isArray(content)
    ? (content as readonly (string | Toned)[])
    : [content as string | Toned];
  return parts
    .map((part): Part => (typeof part === 'string' ? { text: part } : part))
    .map(({ role, text }) => {
      // A command is copied, so a name in it has to stay as it is.
      const shown = role === 'command' ? escapeUnprintable(text) : printable(text);
      return role === undefined ? { text: shown } : { role, text: shown };
    });
}

// Two parts without a space between them, such as a command and its full stop, share a word.
function wordsOf(content: Content, width: number): Word[] {
  const words: Part[][] = [[]];
  for (const part of partsOf(content)) {
    // `claude -p` is one name to a reader, so its flag never starts a line.
    const texts = part.role === 'command' ? [part.text] : part.text.split(/ (?!-p\b)/);
    texts.forEach((text, i) => {
      if (i > 0) words.push([]);
      words.at(-1)?.push({ ...part, text });
    });
  }
  return words.flatMap((word) => broken(word, width));
}

const LONGEST_NAME = 40;
/** A file's path in ordinary letters, perhaps in quotes or before a comma. */
const PLAIN_PATH = /^"?[\w@-]*[./][\w@./-]*[":;,]*$/;

// A path may use the margin, and breaks only after a slash. A name in it that is still too long runs past the
// edge, so that it can be copied. A very long one breaks all the same.
function broken(word: Word, width: number): Word[] {
  const isPath = PLAIN_PATH.test(word.map(({ text }) => text).join(''));
  const room = isPath ? width + MARGIN : width;
  if (lengthOf([word]) <= room || word.some(({ role }) => role === 'command')) return [word];
  const longest = isPath ? Math.max(width, LONGEST_NAME) : width;
  const namesIn = (text: string): string[] =>
    text.split(/(?<=\/)/).flatMap((name) => (columnsOf(name) > longest ? Array.from(name) : [name]));
  const pieces: Part[][] = [[]];
  let used = 0;
  for (const part of word) {
    for (const text of namesIn(part.text)) {
      used += columnsOf(text);
      if (used > width && used > columnsOf(text)) {
        pieces.push([]);
        used = columnsOf(text);
      }
      pieces.at(-1)?.push({ ...part, text });
    }
  }
  return pieces;
}

function lengthOf(line: readonly Word[]): number {
  const spaces = line.length - 1;
  return line.flat().reduce((sum, { text }) => sum + columnsOf(text), spaces);
}

function paintedLine(theme: Theme, line: readonly Word[]): string {
  const runs: Part[] = [];
  const append = (text: string, role?: Role): void => {
    const last = runs.at(-1);
    if (last !== undefined && (last.role === role || text === ' ')) {
      runs[runs.length - 1] = { ...last, text: last.text + text };
    } else {
      runs.push(role === undefined ? { text } : { text, role });
    }
  };
  line.forEach((word, i) => {
    if (i > 0) append(' ');
    for (const { text, role } of word) append(text, role);
  });
  return runs.map(({ text, role }) => (role === undefined ? text : inRole(theme, role, text))).join('');
}

/** Puts a painted label in a column of its own, beside the lines it belongs to. */
export function beside(label: string, column: number, lines: readonly string[]): string[] {
  const [first = '', ...rest] = lines;
  return [padded(label, column) + first, ...indented(rest, column)];
}

/** Moves lines to the right; an empty one stays empty. */
export function indented(lines: readonly string[], columns: number): string[] {
  return lines.map((line) => (line === '' ? '' : ' '.repeat(columns) + line));
}

/** Puts blocks on a page, with the margin at the left and an empty line between them. */
export function page(...blocks: readonly (readonly string[])[]): string {
  const filled = blocks.filter((block) => block.length > 0);
  return `${filled.map((block) => indented(block, MARGIN).join('\n')).join('\n\n')}\n`;
}
