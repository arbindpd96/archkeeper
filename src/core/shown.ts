import type { ShownText } from './inspect/finding.js';
import { INSPECT_LIMITS } from './inspect/limits.js';
import { findSecret } from './secrets.js';
import { countedBlanks, quoted } from './text.js';

/** The most characters of one piece of the folder's text that a report shows (ADR-0020, R8). */
export const MAX_SHOWN = INSPECT_LIMITS.shown;

const SECRET = '(not shown: it looks like a secret)';
const NO_URL = '(not shown: it is no plain URL)';
// Everything up to the next space counts as the URL, since a query may hold any character a shell would end a word at.
const URL_IN_TEXT = /((?<=\b(?:https?|wss?|ftp)):[/\\]*|:\/\/[/\\]*)([^ \t\r\n]*)/gi;
const URL_START = /^[a-z][a-z0-9+.-]*:[/\\]*/i;
const HOST = /^(?:\[[^\]]*\]|[^:\\]*)(?::\d+)?/;
/** What a shell reads as the start of another command, or as a file to read or write. */
const STARTS_COMMAND = /[;|&`<>]|\$[({]/;
/** The dots between the names of a host, those that programs read as one included. */
const DOT = /[.\u3002\uff0e\uff61]/;
const PLAIN_PATH = /^[A-Za-z0-9._/-]+$/;

interface Part {
  readonly text: string;
  /** For a host or what may be one: a person judges it by its letters, and other scripts have some that look the same. */
  readonly ascii?: boolean;
}

interface Masked {
  readonly parts: readonly Part[];
  readonly left: number;
}

function units(character: string): string {
  const codes = Array.from({ length: character.length }, (_, index) => character.charCodeAt(index));
  return codes.map((code) => `\\u${code.toString(16).padStart(4, '0')}`).join('');
}

/** Writes each blank but a space, and each letter that draws nothing, as a JSON `\u` escape; for quoted text. */
export function escapeUnseen(text: string): string {
  return text.replace(/(?! )[\p{Z}\p{Cf}\p{DI}\u2800]/gu, (character) => units(character));
}

/** A script or a value in quotes as a person must see it: nothing in it can move, hide or push away the rest. */
export function saidInFull(text: string): string {
  return escapeUnseen(quoted(countedBlanks(text)));
}

/** A command as {@link saidInFull}; a word that holds a blank or a quote has its own, so that no two look the same. */
export function quotedCommand(words: readonly string[]): string {
  const own = (word: string): string =>
    /^$|[\s"]/.test(word) ? `"${word.replace(/["\\]/g, String.raw`\$&`)}"` : word;
  return saidInFull(words.map(own).join(' '));
}

// A mark at the start of a text would be drawn onto the quote before it.
function escaped(character: string, first: boolean, ascii: boolean): string {
  const unseen = character !== ' ' && /[\p{Z}\p{Cf}\p{DI}\u2800]/u.test(character);
  if (unseen || (ascii && character > '~') || (first && /\p{M}/u.test(character))) return units(character);
  return quoted(character).slice(1, -1);
}

// A hidden character or a line break inside a token keeps its shape from showing, and a person can still put it together.
function looksSecret(text: string): boolean {
  return [text, text.replace(/[\p{C}\p{DI}\u2800]/gu, '')].some((one) => findSecret(one) !== undefined);
}

function finished({ parts, left }: Masked, length: number, max: number): ShownText {
  const text = parts.map((part) => part.text).join('');
  if (looksSecret(text)) return { text: SECRET, cut: length };
  let shown = '';
  let used = 0;
  for (const part of parts) {
    for (const character of part.text) {
      const next = escaped(character, used === 0, part.ascii === true);
      if (shown.length + next.length > max) return { text: shown, cut: left + text.length - used };
      shown += next;
      used += character.length;
    }
  }
  return { text: shown, cut: left };
}

// Programs disagree on where the host ends when a backslash and an `@` are both there, so neither reading is shown.
function hostOf(address: string): string {
  const authority = /^[^/?#]*/.exec(address)?.[0] ?? '';
  if (authority.includes('\\') && authority.includes('@')) return '';
  return HOST.exec(authority.slice(authority.lastIndexOf('@') + 1))?.[0] ?? '';
}

function maskedAddress(address: string): Masked {
  const host = hostOf(address);
  const left = address.length - host.length;
  const end = left === 0 ? '' : `${host === '' ? '' : '/'}…`;
  return { parts: [{ text: host, ascii: true }, { text: end }], left };
}

// A word with a dot may be a host without a scheme, which programs such as `curl` take too.
function wordsOf(text: string): Part[] {
  if (!DOT.test(text)) return [{ text }];
  return text.split(/([ \t\r\n]+)/).map((word) => ({ text: word, ascii: DOT.test(word) }));
}

function withoutAddresses(text: string): Masked & { readonly hidesCommand: boolean } {
  const parts: Part[] = [];
  let left = 0;
  let from = 0;
  let hidesCommand = false;
  for (const match of text.matchAll(URL_IN_TEXT)) {
    const [whole, start = '', address = ''] = match;
    const one = maskedAddress(address);
    for (const word of wordsOf(text.slice(from, match.index))) parts.push(word);
    parts.push({ text: start }, ...one.parts);
    left += one.left;
    hidesCommand ||= one.left > 0 && STARTS_COMMAND.test(address);
    from = match.index + whole.length;
  }
  return { parts: parts.concat(wordsOf(text.slice(from))), left, hidesCommand };
}

/**
 * A text of the folder as a report shows it: on one line, escaped and cut, and each URL only to its host.
 * Nothing is shown of a text that looks like it holds a secret.
 */
export function shownText(text: string, max = MAX_SHOWN): ShownText {
  const { hidesCommand, ...masked } = withoutAddresses(text);
  const shown = finished(masked, text.length, max);
  return hidesCommand ? { ...shown, hidesCommand } : shown;
}

/** The value of a key that holds a URL, down to its scheme and host; {@link shownText} is for a URL among other text. */
export function shownUrl(url: string, max = MAX_SHOWN): ShownText {
  // A URL reader drops these characters wherever they are, so a line break may sit inside a password.
  const plain = url.replace(/[\t\r\n]/g, '').trim();
  const start = URL_START.exec(plain)?.[0];
  if (start === undefined) return { text: NO_URL, cut: url.length };
  const { parts, left } = maskedAddress(plain.slice(start.length));
  return finished({ parts: [{ text: start }, ...parts], left }, url.length, max);
}

/**
 * A path of the folder as a report shows it, escaped and cut like any other text of it.
 * Only a plain path goes without quotes, so that no name can hold words that pass for the kit's.
 */
export function shownPath(path: string, max = MAX_SHOWN): string {
  const shown = finished({ parts: [{ text: path }], left: 0 }, path.length, max);
  const bare = shown.text === SECRET || (shown.cut === 0 && PLAIN_PATH.test(path));
  return bare ? shown.text : inQuotes(shown);
}

/** A shown text in quotes it cannot close, with the number of characters left out, to print after a label. */
export function inQuotes({ text, cut, hidesCommand }: ShownText): string {
  if (cut === 0) return `"${text}"`;
  const more = hidesCommand === true ? '; they may hold another command: open the file' : '';
  return `"${text}" (+${String(cut)} ${cut === 1 ? 'character' : 'characters'} not shown${more})`;
}
