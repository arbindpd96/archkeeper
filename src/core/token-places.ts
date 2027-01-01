import type { LexedText } from './bounded-lexer.js';

/** The fields of a marked token that the kit's walks read. */
export interface WalkedToken {
  readonly type: string;
  readonly raw?: string;
  readonly text?: string;
  readonly href?: string;
  readonly lang?: string;
  readonly tokens?: readonly WalkedToken[];
  readonly items?: readonly WalkedToken[];
}

/** For each character of a token's text, its offset in the lexed text; undefined for white space and unfound text. */
export type Offsets = readonly (number | undefined)[];

/** Part of the lexed text without its white space, with the offset of each character left. */
interface Compact {
  readonly text: string;
  readonly offsets: readonly number[];
}

/** Where each line of a token starts in a {@link Compact} text, where the last one ends, and whether all are there. */
interface Lines {
  readonly starts: Offsets;
  readonly end: number;
  readonly found: boolean;
}

const SPACE = /\s/;
const SPACES = /\s+/g;

function compactOf(source: string, from: number, to: number): Compact {
  const offsets: number[] = [];
  for (let index = from; index < to; index += 1) {
    if (!SPACE.test(source.charAt(index))) offsets.push(index);
  }
  return { text: source.slice(from, to).replace(SPACES, ''), offsets };
}

/** What a token holds of the source: its `text` for a text token, which may lack its raw text's line ends, else `raw`. */
export function writtenText(token: WalkedToken): string {
  return (token.type === 'text' ? token.text : token.raw) ?? '';
}

// marked rewrites the indentation, tabs and quote marks of what a list or a quote holds, so a token's lines are
// looked up one by one without white space, each after the one before.
function linesIn(scope: string, written: string, from: number): Lines {
  let end = from;
  let found = true;
  const starts = written.split('\n').map((line) => {
    const text = line.replace(SPACES, '');
    const start = text === '' ? -1 : scope.indexOf(text, end);
    if (start !== -1) end = start + text.length;
    else if (text !== '') found = false;
    return start === -1 ? undefined : start;
  });
  return { starts, end, found };
}

function offsetsOf(written: string, starts: Offsets, offsets: readonly number[]): Offsets {
  let line = 0;
  let next = starts[0];
  return Array.from({ length: written.length }, (_, index) => {
    const character = written.charAt(index);
    if (character === '\n') {
      line += 1;
      next = starts[line];
    }
    if (next === undefined || SPACE.test(character)) return undefined;
    next += 1;
    return offsets[next - 1];
  });
}

/** The part of the lexed text, from one offset up to another, that a token's text is somewhere in. */
export interface Span {
  readonly from: number;
  readonly to: number;
}

/**
 * Called for each token in document order, a parent before its children; `offsets` works its places out when asked.
 * `span` starts at the token, or where the one before it ends when some of its text was not found, and ends with its
 * parent.
 */
export type VisitPlaced = (token: WalkedToken, offsets: () => Offsets, span: Span) => void;

function spanOf(scope: Compact, start: number): Span {
  const last = scope.offsets[scope.text.length - 1] ?? -1;
  return { from: scope.offsets[start] ?? last + 1, to: last + 1 };
}

function visitWithin(
  tokens: readonly WalkedToken[],
  scope: Compact,
  from: number,
  visit: VisitPlaced,
): number {
  let cursor = from;
  for (const token of tokens) {
    const written = writtenText(token);
    const lines = linesIn(scope.text, written, cursor);
    const first = lines.found ? lines.starts.find((place) => place !== undefined) : undefined;
    const start = first ?? cursor;
    visit(token, () => offsetsOf(written, lines.starts, scope.offsets), spanOf(scope, start));
    const children = [...(token.tokens ?? []), ...(token.items ?? [])];
    const inner = lines.found ? { ...scope, text: scope.text.slice(0, lines.end) } : scope;
    const last = visitWithin(children, inner, start, visit);
    cursor = Math.max(lines.end, last);
  }
  return cursor;
}

/**
 * Visits every token of a lexed text with where its characters stand in it. A top-level token starts exactly where
 * marked read it, so a link reference definition, which marked leaves out of the tokens, never shifts the ones after
 * it (#42); a nested token is looked up inside its parent, after the token before it.
 */
export function visitPlaced(lexed: LexedText, visit: VisitPlaced): void {
  for (const [index, token] of lexed.tokens.entries()) {
    const to = lexed.starts[index + 1] ?? lexed.source.length;
    visitWithin([token], compactOf(lexed.source, lexed.starts[index] ?? 0, to), 0, visit);
  }
}

/** From the first to the last character of a token that was found, or the span it is in. */
export function extentOf(offsets: Offsets, span: Span): Span {
  const from = offsets.find((offset) => offset !== undefined);
  const to = offsets.findLast((offset) => offset !== undefined);
  return from === undefined || to === undefined ? span : { from, to: to + 1 };
}

/** The line, counted from 1, that each of these ascending offsets of a text with LF line ends is on. */
export function linesAt(source: string, offsets: readonly number[]): number[] {
  let line = 1;
  let next = source.indexOf('\n');
  return offsets.map((offset) => {
    while (next !== -1 && next < offset) {
      line += 1;
      next = source.indexOf('\n', next + 1);
    }
    return line;
  });
}

/** The line, counted from 1, that one offset of a text with LF line ends is on. */
export function lineAt(text: string, offset: number): number {
  return linesAt(text, [offset])[0] ?? 1;
}

function lineBreaks(text: string): number[] {
  const breaks: number[] = [];
  for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) breaks.push(at);
  return breaks;
}

/** {@link lineAt} for many offsets of one text, in any order. */
export function lineLookup(text: string): (offset: number) => number {
  // A binary search: a file of thousands of findings would otherwise be read from its start for each of them.
  const breaks = lineBreaks(text);
  return (offset) => {
    let from = 0;
    let to = breaks.length;
    while (from < to) {
      const middle = Math.floor((from + to) / 2);
      if ((breaks[middle] ?? 0) < offset) from = middle + 1;
      else to = middle;
    }
    return from + 1;
  };
}
