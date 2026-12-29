import { findSecret } from '../secrets.js';
import { quoted } from '../text.js';
import type { ShownText } from './finding.js';

/** The most characters of one piece of the folder's text that a report shows (ADR-0020, R8). */
export const MAX_SHOWN = 200;

const SECRET = '(not shown: it looks like a secret)';
const NO_URL = '(not shown: it is no plain URL)';
// Everything up to the next space counts as the URL, since a query may hold any character a shell would end a word at.
const URL_IN_TEXT = /((?<=\b(?:https?|wss?|ftp)):[/\\]*|:\/\/[/\\]*)([^ \t\r\n]*)/gi;
const URL_START = /^[a-z][a-z0-9+.-]*:[/\\]*/i;
const HOST = /^(?:\[[^\]]*\]|[^:\\]*)(?::\d+)?/;

interface Masked {
  readonly text: string;
  readonly left: number;
}

function escaped(character: string): string {
  if (character === ' ' || !/[\p{Z}\p{Cf}\p{DI}]/u.test(character)) return quoted(character).slice(1, -1);
  const units = Array.from({ length: character.length }, (_, index) => character.charCodeAt(index));
  return units.map((unit) => `\\u${unit.toString(16).padStart(4, '0')}`).join('');
}

// A hidden character or a line break inside a token keeps its shape from showing, and a person can still put it together.
function looksSecret(text: string): boolean {
  return [text, text.replace(/[\p{C}\p{DI}]/gu, '')].some((one) => findSecret(one) !== undefined);
}

function finished({ text, left }: Masked, length: number, max: number): ShownText {
  if (looksSecret(text)) return { text: SECRET, cut: length };
  let shown = '';
  let used = 0;
  for (const character of text) {
    const next = escaped(character);
    if (shown.length + next.length > max) break;
    shown += next;
    used += character.length;
  }
  return { text: shown, cut: left + text.length - used };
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
  return { text: left === 0 ? host : `${host === '' ? '' : `${host}/`}…`, left };
}

function withoutAddresses(text: string): Masked {
  let left = 0;
  const masked = text.replace(URL_IN_TEXT, (_whole, start: string, address: string) => {
    const one = maskedAddress(address);
    left += one.left;
    return `${start}${one.text}`;
  });
  return { text: masked, left };
}

/**
 * A command, name or other text of the folder as the report and `--json` show it: one line, escaped, each URL down to
 * its scheme and host, cut when long, and nothing of a text that looks like it holds a secret.
 */
export function shownText(text: string, max = MAX_SHOWN): ShownText {
  return finished(withoutAddresses(text), text.length, max);
}

/** The value of a key that holds a URL, down to its scheme and host; {@link shownText} is for a URL among other text. */
export function shownUrl(url: string, max = MAX_SHOWN): ShownText {
  // A URL reader drops these characters wherever they are, so a line break may sit inside a password.
  const plain = url.replace(/[\t\r\n]/g, '').trim();
  const start = URL_START.exec(plain)?.[0];
  if (start === undefined) return { text: NO_URL, cut: url.length };
  const { text, left } = maskedAddress(plain.slice(start.length));
  return finished({ text: start + text, left }, url.length, max);
}

/** The number of characters left out, as a report says it. */
function leftOut(cut: number): string {
  return `(+${String(cut)} ${cut === 1 ? 'character' : 'characters'} not shown)`;
}

/** A path of the folder as the report and `--json` show it, escaped and cut like any other text of the folder. */
export function shownPath(path: string, max = MAX_SHOWN): string {
  const { text, cut } = finished({ text: path, left: 0 }, path.length, max);
  return cut === 0 || text === SECRET ? text : `${text}… ${leftOut(cut)}`;
}

/** A shown text in quotes it cannot close, with the number of characters left out, to print after a label. */
export function inQuotes({ text, cut }: ShownText): string {
  return cut === 0 ? `"${text}"` : `"${text}" ${leftOut(cut)}`;
}
