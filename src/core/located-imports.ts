import { type LexedText, lexedTokens, type LexRefusal } from './bounded-lexer.js';
import { skipsMemoryFile, splitFrontmatter } from './memory-frontmatter.js';
import { type FoundImport, walk } from './memory-imports.js';
import { nestedPathsOffset } from './nested-paths.js';
import { toLf } from './text.js';
import { linesAt, type Offsets, type Span, visitPlaced } from './token-places.js';

/** An import Claude Code reads: its path as `memoryImports` gives it, and where the file writes it. */
export interface LocatedImport {
  readonly path: string;
  /** The word as written, from its `@` to the next white space no backslash escapes, such as `@docs/a.md#rules**`. */
  readonly raw: string;
  /** Counted from 1 in the whole file, with CRLF read as one line break. */
  readonly line: number;
  /**
   * Where its `@` is in the whole file with LF line ends, a byte-order mark counted.
   * Undefined where marked rewrote the text past finding: `raw` is then made from the path, and `line` is near it.
   */
  readonly offset: number | undefined;
}

/**
 * A memory file's imports, or why there are none to give: Claude Code skips the file, or the kit cannot tell.
 * `line` is where the cause stands, or 1 where it is the whole file.
 */
export type LocatedImports =
  | { readonly kind: 'read'; readonly imports: readonly LocatedImport[] }
  | { readonly kind: 'skipped'; readonly reason: 'size' | 'nul'; readonly line: number }
  | {
      readonly kind: 'unanalysed';
      readonly reason: LexRefusal | 'nul' | 'nested-paths';
      readonly line: number;
    };

const WRITTEN_WORD = /@(?:\\ |\S)*/y;

function lineBreaks(text: string): number {
  return toLf(text).split('\n').length - 1;
}

// marked drops the `\` of a `\]` or `\[` in a link's text, so the word is searched for with and without each.
function writtenForms(path: string): RegExp {
  const escaped = path.replace(/[\\^$.*+?()[\]{}|/]/g, String.raw`\$&`).replaceAll(' ', String.raw`\\ `);
  return new RegExp(`@${escaped.replace(/\\[[\]]/g, String.raw`\\?$&`)}`, 'g');
}

function searched(source: string, path: string, { from, to }: Span): number | undefined {
  const forms = writtenForms(path);
  const found = forms.exec(source.slice(from, to));
  return found === null ? undefined : from + found.index;
}

function writtenWord(source: string, offset: number | undefined, path: string): string {
  if (offset === undefined) return `@${path}`;
  WRITTEN_WORD.lastIndex = offset;
  return WRITTEN_WORD.exec(source)?.[0] ?? `@${path}`;
}

interface PlacedImport {
  readonly path: string;
  /** Where its `@` is, if that was found. */
  readonly offset: number | undefined;
  /** The same, or else where the text it is in starts. */
  readonly near: number;
}

// After a word that is not found, the token is not searched again, or a text of many such words would take long.
function placedIn(source: string, own: readonly FoundImport[], places: Offsets, span: Span): PlacedImport[] {
  let rest = span;
  return own.map(({ index, path }) => {
    const known = places[index];
    const exact = known !== undefined && source.startsWith('@', known);
    const offset = exact ? known : searched(source, path, rest);
    rest = { from: offset === undefined ? span.to : offset + 1, to: span.to };
    return { path, offset, near: offset ?? span.from };
  });
}

// A list item's text is matched both whole and by its inline tokens, so the map keeps each import once. The walk and
// the visit meet the tokens in the same order.
function placedImports(lexed: LexedText): LocatedImport[] {
  const found: FoundImport[] = [];
  walk(lexed.tokens, found);
  const placed = new Map<string, PlacedImport>();
  let next = 0;
  visitPlaced(lexed, (token, offsets, span) => {
    const first = next;
    while (found[next]?.token === token) next += 1;
    if (next === first) return;
    for (const one of placedIn(lexed.source, found.slice(first, next), offsets(), span)) {
      placed.set(`${String(one.offset)} ${String(one.near)} ${one.path}`, one);
    }
  });
  const sorted = [...placed.values()].sort((left, right) => left.near - right.near);
  const lines = linesAt(
    lexed.source,
    sorted.map(({ near }) => near),
  );
  return sorted.map(({ path, offset }, index) => ({
    path,
    raw: writtenWord(lexed.source, offset, path),
    line: lines[index] ?? 1,
    offset,
  }));
}

/**
 * The imports of a memory file, each with its line and its word as written, or why there are none to give.
 * Unlike `memoryImports`, it reads the body under a frontmatter with `paths` too, unless that value nests itself.
 * `lex` lexes the body, for a caller that keeps its tokens.
 */
export function locatedImports(text: string, lex = lexedTokens): LocatedImports {
  if (skipsMemoryFile(text)) return { kind: 'skipped', reason: 'size', line: 1 };
  const { frontmatter = '', body } = splitFrontmatter(text);
  const head = toLf(text.slice(0, text.length - body.length));
  const nested = nestedPathsOffset(frontmatter);
  if (nested !== undefined) {
    const line = lineBreaks(text.slice(0, text.indexOf(frontmatter) + nested)) + 1;
    return { kind: 'unanalysed', reason: 'nested-paths', line };
  }
  const lexed = lex(body);
  if (typeof lexed === 'string') return { kind: 'unanalysed', reason: lexed, line: 1 };
  const linesAbove = lineBreaks(head);
  const imports = placedImports(lexed).map((found) => ({
    ...found,
    line: linesAbove + found.line,
    offset: found.offset === undefined ? undefined : head.length + found.offset,
  }));
  const nuls = imports.filter(({ path }) => path.includes('\0'));
  // Claude Code may drop an absolute path before it meets the NUL in it (reference §2.1).
  const certain = nuls.find(({ path }) => !path.startsWith('/'));
  if (certain !== undefined) return { kind: 'skipped', reason: 'nul', line: certain.line };
  const [possible] = nuls;
  return possible === undefined
    ? { kind: 'read', imports }
    : { kind: 'unanalysed', reason: 'nul', line: possible.line };
}
