import { BRAND } from '../../../core/brand.js';
import { escapeUnprintable, quoted } from '../../../core/text.js';
import { readProjectFile } from '../../../system/project.js';
import { booleanOption, readModuleOptions } from '../options.js';
import { type StateWrite, writeState } from '../state.js';
import type { Declaration } from './declarations.js';
import type { ProjectIndex } from './index-store.js';

const MODULE = 'duplicate-check';
const LIST = 'code-index.txt';
/** Where the lookup list is, from the project's root. */
export const LIST_PATH = `${BRAND.stateDir}/local/${LIST}`;
const MAX_LIST_LENGTH = 2_000_000;
const MAX_NAME = 80;
const MAX_PATH = 200;
// Characters that show as nothing, some of which count as letters of a name.
const UNSEEN = /\p{Default_Ignorable_Code_Point}/u;

/** Whether the project keeps a lookup list; not when its config cannot be read, since that may say no. */
export function keepsList(projectDir: string): boolean {
  const options = readModuleOptions(projectDir, MODULE);
  return 'values' in options && booleanOption(options.values, 'codeList', true) === true;
}

// A declaration's line. None when its name or path is so long that it could be a message, or holds what shows as nothing.
// A path that could be read as more than a path stands in quotes.
function lineOf(file: string, { name, line, text }: Declaration): string[] {
  const whole = `${name} ${/[\s:"]/.test(file) ? quoted(file) : file}:${String(line)} ${text}`;
  const isOdd = name.length > MAX_NAME || file.length > MAX_PATH || UNSEEN.test(whole);
  return isOdd ? [] : [escapeUnprintable(whole)];
}

// The first lines that stay within a length together.
function firstLines(lines: readonly string[], maxLength: number): readonly string[] {
  let length = 0;
  const cut = lines.findIndex((line) => (length += line.length + 1) > maxLength);
  return cut === -1 ? lines : lines.slice(0, cut);
}

const counted = (count: number, one: string): string => `${String(count)} ${one}${count === 1 ? '' : 's'}`;

/** The lookup list: a line that says what it holds, then each declaration by name with its file, line and arguments. */
export function listText({ declared, unread, isListed }: ProjectIndex, maxLength = MAX_LIST_LENGTH): string {
  const linesOf = (withMembers: boolean): string[] =>
    declared
      .flatMap(([file, declarations]) =>
        declarations.filter(({ member }) => withMembers || !member).flatMap((one) => lineOf(file, one)),
      )
      .sort();
  const whole = linesOf(true);
  const isWhole = firstLines(whole, maxLength) === whole;
  const names = isWhole ? whole : linesOf(false);
  const lines = firstLines(names, maxLength);
  const notRead = unread > 0 ? `, ${counted(unread, 'file')} not read yet` : '';
  const cut =
    names.length > lines.length ? ` and the last ${counted(names.length - lines.length, 'name')}` : '';
  const head = [
    `# name file:line first-line (${counted(lines.length, 'declaration')}${notRead})`,
    isWhole ? '' : `, methods${cut} left out`,
    isListed ? '' : '; git was slow, so new files are missing',
  ];
  return `${[head.join(''), ...lines].join('\n')}\n`;
}

/**
 * Brings the lookup list up to date, and empties it without an index or in a project that keeps none.
 * The stored text, which anyone may have written, is only compared; a longer one cannot be the same and stays unread.
 * Returns how the write went, if there was one: where it is refused, as for a link, a wrong list may stay.
 */
export function updateList(projectDir: string, index: ProjectIndex | undefined): StateWrite | undefined {
  const text = index && keepsList(projectDir) ? listText(index) : '';
  const stored = readProjectFile(projectDir, LIST_PATH, Buffer.byteLength(text));
  if ('missing' in stored ? text === '' : 'text' in stored && stored.text === text) return undefined;
  return writeState(projectDir, LIST, text);
}
