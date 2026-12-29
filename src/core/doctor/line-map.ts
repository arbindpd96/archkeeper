import { type LexedText, lexedTokens } from '../bounded-lexer.js';
import { uncommentedSegments } from '../imports.js';
import { type LocatedImport, locatedImports, splitFrontmatter } from '../memory-imports.js';
import { toLf } from '../text.js';
import { linesAt, type Offsets, type Span, visitPlaced } from '../token-places.js';
import { looksLikeFile } from './import-target.js';

/** Where an `@path` sits that Claude Code does not read as an import (#42). */
export type UnreadPlace = 'frontmatter' | 'code-span' | 'html' | 'quoted' | 'after-character';

/** An `@path` that looks like an import and is not read as one. */
export interface UnreadWord {
  readonly path: string;
  readonly line: number;
  readonly place: UnreadPlace;
}

/** A fence or comment that never closes, with the imports after it, which would load if it did. */
export interface Unclosed {
  readonly kind: 'fence' | 'comment';
  /** The fence's characters, or `<!--`. */
  readonly opening: string;
  readonly line: number;
  readonly imports: readonly LocatedImport[];
}

interface Candidate {
  readonly path: string;
  /** Where its `@` is, and where the word ends, in the whole file with LF line ends. */
  readonly offset: number;
  readonly end: number;
}

/** Part of the lexed text that is not plain text; `silent` for code and comments, where no import is meant. */
interface Region extends Span {
  readonly place: 'code-span' | 'html' | 'silent';
}

const WORD = /(?:^|[\s(\-/|~"'`])@["']?((?:\\ |[^\s\\`"'()|~<>])+)/g;
const TAIL = new Set('.,;:!?)]*\'"');
const BEFORE_SPAN = /^[\s>]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)?`+[ \t]*$/;
const AFTER_SPAN = /^[ \t]*`+[ \t]*(?:\n|$)/;
// The most characters looked at on each side of a word, so that many words on one long line take no longer.
const NEAR = 80;
const FENCE = /^\n* {0,3}(`{3,}|~{3,})/;
const COMMENT = '<!--';

/** A word without the punctuation that ends a sentence, a quote or an emphasis after it. */
export function withoutTail(word: string): string {
  let end = word.length;
  while (end > 0 && TAIL.has(word.charAt(end - 1))) end -= 1;
  return word.slice(0, end);
}

function candidatesIn(source: string, imports: readonly LocatedImport[]): Candidate[] {
  const offsets = new Set(imports.map(({ offset }) => offset));
  const unplaced = new Set(imports.filter(({ offset }) => offset === undefined).map(({ path }) => path));
  return [...source.matchAll(WORD)].flatMap((match) => {
    const [whole, written = ''] = match;
    const offset = match.index + whole.indexOf('@');
    const path = withoutTail((written.split('#', 1)[0] ?? '').replaceAll(String.raw`\ `, ' '));
    if (offsets.has(offset) || unplaced.has(path) || !looksLikeFile(path)) return [];
    return [{ path, offset, end: match.index + whole.length }];
  });
}

/** From the first to the last character of a token that was found, or the span it is in. */
export function extentOf(offsets: Offsets, span: Span): Span {
  const from = offsets.find((offset) => offset !== undefined);
  const to = offsets.findLast((offset) => offset !== undefined);
  return from === undefined || to === undefined ? span : { from, to: to + 1 };
}

function htmlRegions(source: string, { from, to }: Span): Region[] {
  const raw = source.slice(from, to);
  const unclosed = raw.lastIndexOf(COMMENT) > raw.lastIndexOf('-->');
  const kept = unclosed ? [] : uncommentedSegments(raw);
  let end = from;
  const regions = kept.flatMap(({ start, text }): Region[] => {
    const comment: Region = { from: end, to: from + start, place: 'silent' };
    end = from + start + text.length;
    return [comment, { from: from + start, to: end, place: 'html' }];
  });
  return [...regions, { from: end, to, place: 'silent' }];
}

function regionsIn(lexed: LexedText): Region[] {
  // One list per token, joined at the end: a block of many comments has more regions than one call takes arguments.
  const regions: Region[][] = [];
  visitPlaced(lexed, ({ type }, offsets, span) => {
    if (type === 'html') regions.push(htmlRegions(lexed.source, extentOf(offsets(), span)));
    if (type === 'code') regions.push([{ ...extentOf(offsets(), span), place: 'silent' }]);
    if (type === 'codespan') regions.push([{ ...extentOf(offsets(), span), place: 'code-span' }]);
  });
  return regions
    .flat()
    .filter(({ from, to }) => to > from)
    .sort((left, right) => left.from - right.from);
}

function isWholeLine(source: string, { offset, end }: Candidate): boolean {
  const above = source.slice(Math.max(0, offset - NEAR), offset);
  const start = above.lastIndexOf('\n') + 1;
  if (start === 0 && offset > NEAR) return false;
  return BEFORE_SPAN.test(above.slice(start)) && AFTER_SPAN.test(source.slice(end, end + NEAR));
}

function placeInText(source: string, offset: number): UnreadPlace | undefined {
  const before = source.charAt(offset - 1);
  if (/["']/.test(before) || /["']/.test(source.charAt(offset + 1))) return 'quoted';
  return offset > 0 && /[(\-/|~]/.test(before) ? 'after-character' : undefined;
}

function placeInRegion(
  source: string,
  candidate: Candidate,
  place: Region['place'],
): UnreadPlace | undefined {
  if (place === 'silent') return undefined;
  return place === 'html' || isWholeLine(source, candidate) ? place : undefined;
}

/**
 * Finds each `@path` in a memory file that `imports`, its {@link locatedImports}, leaves out for where it sits: none
 * in code, in a comment, or in a code span that is only part of its line, where people write about an import.
 */
export function unreadWords(
  text: string,
  imports: readonly LocatedImport[],
  lex = lexedTokens,
): UnreadWord[] {
  const source = toLf(text);
  const candidates = candidatesIn(source, imports);
  if (candidates.length === 0) return [];
  const { body, frontmatter } = splitFrontmatter(text);
  const lexed = lex(body);
  if (typeof lexed === 'string') return [];
  const bodyAt = source.length - lexed.source.length;
  const regions = regionsIn(lexed);
  let next = 0;
  const placeOf = (candidate: Candidate): UnreadPlace | undefined => {
    const inBody = candidate.offset - bodyAt;
    if (inBody < 0) return frontmatter === undefined ? undefined : 'frontmatter';
    while ((regions[next]?.to ?? Infinity) <= inBody) next += 1;
    const region = regions[next];
    return region === undefined || region.from > inBody
      ? placeInText(source, candidate.offset)
      : placeInRegion(source, candidate, region.place);
  };
  const lines = linesAt(
    source,
    candidates.map(({ offset }) => offset),
  );
  return candidates.flatMap((candidate, index) => {
    const place = placeOf(candidate);
    return place === undefined ? [] : [{ path: candidate.path, line: lines[index] ?? 1, place }];
  });
}

function openingOf(raw: string, type: string): Pick<Unclosed, 'kind' | 'opening'> | undefined {
  if (type === 'html') {
    const isOpen = raw.trimStart().startsWith(COMMENT) && !raw.includes('-->');
    return isOpen ? { kind: 'comment', opening: COMMENT } : undefined;
  }
  const opening = type === 'code' ? FENCE.exec(raw)?.[1] : undefined;
  if (opening === undefined) return undefined;
  const [, ...rest] = raw.trim().split('\n');
  const last = (rest.at(-1) ?? '').trim();
  return last.startsWith(opening) && /^[`~]+$/.test(last) ? undefined : { kind: 'fence', opening };
}

/** Finds the fence or comment that runs to the end of a memory file unclosed and hides imports there (#42). */
export function unclosedBlock(text: string, lex: typeof lexedTokens): Unclosed | undefined {
  if (!text.includes('@') || !/```|~~~|<!--/.test(text)) return undefined;
  const lexed = lex(splitFrontmatter(text).body);
  if (typeof lexed === 'string') return undefined;
  const index = lexed.tokens.findLastIndex(({ type }) => type !== 'space');
  const token = lexed.tokens[index];
  const start = lexed.starts[index] ?? 0;
  const raw = lexed.source.slice(start);
  const open = token === undefined ? undefined : openingOf(raw, token.type);
  if (open === undefined) return undefined;
  const at = start + raw.indexOf(open.opening);
  const above = toLf(text).length - lexed.source.length;
  const [line = 1] = linesAt(toLf(text), [above + at]);
  // The rest is read as text of its own; the line break before it keeps a `---` there from reading as frontmatter.
  const rest = locatedImports(`\n${lexed.source.slice(at + open.opening.length)}`);
  const imports = rest.kind === 'read' ? rest.imports.filter(({ path }) => looksLikeFile(path)) : [];
  if (imports.length === 0) return undefined;
  return { ...open, line, imports: imports.map((one) => ({ ...one, line: one.line + line - 2 })) };
}
