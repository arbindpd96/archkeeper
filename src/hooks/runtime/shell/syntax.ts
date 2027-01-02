import type { RawCommand, Word } from './types.js';

/** Splits a list of words written as text; the bundler would print an array literal with one word per line. */
export function wordList(text: string): string[] {
  return text.trim().split(/\s+/);
}

/** The words of a list written as text, as a set. */
export function wordSet(text: string): ReadonlySet<string> {
  return new Set(wordList(text));
}

/** The options of a program that take a value: short letters and long names. */
export interface ValueOptions {
  readonly short?: string;
  readonly long?: readonly string[];
}

/** Builds ValueOptions from the letters and the long names, written as text without their dashes. */
export function takes(short: string, long = ''): ValueOptions {
  return { short, long: wordList(long).map((name) => `--${name}`) };
}

const SHELLS: ReadonlySet<string> = wordSet(
  'sh bash zsh dash ksh mksh pdksh oksh ash yash posh rbash fish csh tcsh',
);

const ASSIGNMENT = /^[A-Za-z_]\w*\+?=/;

/** Shell options that take the next word as their value, shared by the parser and the interpreter reader. */
export const SHELL_VALUE_OPTIONS: readonly string[] = wordList('-o +o -O +O --rcfile --init-file');

/** Raised when a command is malformed or parses differently across shells, so it cannot be judged. */
export class ShellSyntaxError extends Error {
  override name = 'ShellSyntaxError';
}

/** Tells whether a program is a shell that runs `-c` code, a script file or stdin. */
export function isShell(program: string): boolean {
  return SHELLS.has(program);
}

/** Tells whether a word holds a `$` or backtick expansion; it errs towards yes, since quoting is gone. */
export function hasExpansion(word: string): boolean {
  return /[$`]/.test(word);
}

/** Splits `name=value` at its first `=`; without one there is no value. */
export function splitAtEquals(text: string): [name: string, value?: string] {
  const equals = text.indexOf('=');
  return equals === -1 ? [text] : [text.slice(0, equals), text.slice(equals + 1)];
}

/** Tells whether a word starts with a `NAME=` or `NAME+=` variable assignment. */
export function isAssignment(word: string): boolean {
  return ASSIGNMENT.test(word);
}

/** The assignments of a command that does nothing else, or of an `export`; such a command never fails. */
export function assignmentsOf({ words, redirects, subs }: RawCommand): string[] {
  const texts = words.map(({ text }) => text).filter((text, index) => index > 0 || text !== 'export');
  return redirects.length + subs.length === 0 && texts.every(isAssignment) ? texts : [];
}

/** The reserved words that open a compound command, with the word that closes each. */
export const COMPOUND_ENDS: ReadonlyMap<string, string> = new Map([
  ['{', '}'],
  ['if', 'fi'],
  ['case', 'esac'],
  ...wordList('for select while until').map((word): [string, string] => [word, 'done']),
]);

function endsRepeat(text: string, [first]: readonly Word[]): boolean {
  return first?.text === 'repeat' && (text === 'do' || COMPOUND_ENDS.has(text));
}

/**
 * Whether a word starts the body of a compound command right behind `words`, its head.
 * `head` is the reserved word or `]]` that the words follow.
 */
export function endsHead(head: string, { quoted, text }: Word, words: readonly Word[]): boolean {
  if (quoted) return false;
  if (/^(?:for|select)$/.test(head)) return text === 'do' && words[1]?.text !== 'in';
  if (head === ']]') return text === 'do' || text === 'then';
  if (head === 'coproc') return words.length === 1 && COMPOUND_ENDS.has(text);
  return words.length === 2 && endsRepeat(text, words);
}
