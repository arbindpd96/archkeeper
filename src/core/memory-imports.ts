import { type LexedText, lexedTokens, type LexRefusal } from './bounded-lexer.js';
import { type Segment, uncommentedSegments } from './imports.js';
import { nestedPathsOffset } from './nested-paths.js';
import { BYTE_ORDER_MARK, toLf } from './text.js';
import { linesAt, type Offsets, type Span, visitPlaced, type WalkedToken } from './token-places.js';

/** Claude Code 2.1.295 skips a memory file larger than this many bytes, imports and all (reference §2.1). */
export const MEMORY_FILE_BYTES = 4_194_304;
const FRONTMATTER = /^(---\s*\n([\s\S]*?)---)\s*\n?/;
// Claude Code expands a frontmatter's `paths` recursively, so a self-referential value, which takes a YAML alias, or
// a deeply nested one overflows its stack and it skips the file. A backslash escape could spell either in a key.
const SKIPPED_FRONTMATTER = /paths|[*\\]/;
const IMPORT = /(?:^|\s)@((?:[^\s\\]|\\ )+)/g;
const SYMBOLS_ONLY = /^[#%^&*()]+/;
const PATH_START = /^[a-zA-Z0-9._-]/;

/** The Claude Code version whose import grammar the kit ports, which doctor prints with its findings (#42). */
export const IMPORT_GRAMMAR_VERSION = '2.1.295';

/** An import the walk found, as Claude Code reads it, with where its `@` is in the {@link writtenText} of its token. */
interface FoundImport {
  readonly token: WalkedToken;
  readonly index: number;
  readonly path: string;
}

/** Whether Claude Code skips a memory file of this text for its size, so that none of its imports load. */
export function skipsMemoryFile(text: string): boolean {
  // A UTF-16 unit takes one to three UTF-8 bytes, so only a length between a third of the limit and the limit
  // needs the text encoded.
  if (text.length * 3 <= MEMORY_FILE_BYTES) return false;
  if (text.length > MEMORY_FILE_BYTES) return true;
  return new TextEncoder().encode(text).byteLength > MEMORY_FILE_BYTES;
}

function frontmatterIn(body: string): RegExpExecArray | null {
  return body.includes('---', 3) ? FRONTMATTER.exec(body) : null;
}

/**
 * Where the YAML frontmatter Claude Code reads at the top of a memory file without a byte-order mark ends: just
 * after its closing `---`, or 0 when the text opens with none.
 */
export function frontmatterEnd(body: string): number {
  return frontmatterIn(body)?.[1]?.length ?? 0;
}

/** A memory file's text after a leading byte-order mark and YAML frontmatter, or all of it when it has none. */
interface SplitText {
  readonly frontmatter?: string;
  readonly body: string;
}

/** Splits a memory file as Claude Code does before it reads imports; `body` is always the end of `text`. */
export function splitFrontmatter(text: string): SplitText {
  const body = text.startsWith(BYTE_ORDER_MARK) ? text.slice(1) : text;
  const match = frontmatterIn(body);
  return match === null ? { body: text } : { frontmatter: match[2] ?? '', body: body.slice(match[0].length) };
}

function importable(path: string): boolean {
  if (path.startsWith('./') || path.startsWith('~/') || (path.startsWith('/') && path !== '/')) return true;
  return !path.startsWith('@') && !SYMBOLS_ONLY.test(path) && PATH_START.test(path);
}

// Where an index of the joined segments is in the text they come from; the indexes asked for must ascend.
function indexInText(segments: readonly Segment[]): (index: number) => number {
  let current = 0;
  let before = 0;
  return (index) => {
    let segment = segments[current];
    while (segment !== undefined && index >= before + segment.text.length) {
      before += segment.text.length;
      current += 1;
      segment = segments[current];
    }
    return (segment?.start ?? 0) + index - before;
  };
}

function addImports(token: WalkedToken, segments: readonly Segment[], found: FoundImport[]): void {
  const inText = indexInText(segments);
  for (const match of segments
    .map(({ text }) => text)
    .join('')
    .matchAll(IMPORT)) {
    const path = (match[1] ?? '').split('#', 1)[0]?.replaceAll('\\ ', ' ') ?? '';
    if (path === '' || !importable(path)) continue;
    found.push({ token, index: inText(match.index + match[0].indexOf('@')), path: path.trim() });
  }
}

// What an HTML token that opens with a closed comment leaves once its comments are cut out; nothing otherwise.
// Claude Code cuts them with /<!--[\s\S]*?-->/g, which rescans to the end from each unclosed `<!--`;
// uncommentedSegments gives the same text in linear time.
function commentLeftover(raw: string): Segment[] {
  const opened = raw.trimStart();
  return opened.startsWith('<!--') && opened.includes('-->') ? uncommentedSegments(raw) : [];
}

const SKIPPED_TYPES = new Set(['code', 'codespan']);

function walk(tokens: readonly WalkedToken[], found: FoundImport[]): void {
  for (const token of tokens) {
    if (SKIPPED_TYPES.has(token.type)) continue;
    if (token.type === 'html') {
      addImports(token, commentLeftover(token.raw ?? ''), found);
      continue;
    }
    if (token.type === 'text') addImports(token, [{ start: 0, text: token.text ?? '' }], found);
    walk(token.tokens ?? [], found);
    walk(token.items ?? [], found);
  }
}

/**
 * Lists the `@` imports Claude Code 2.1.295 reads in a memory file's text, as written: each cut at `#`, `\ `
 * unescaped and trimmed. This ports its extractor word for word (functions FOe, z7n with ni, and Q7n in the
 * 2.1.295 binary; reference §2.1): drop a leading byte-order mark and YAML frontmatter, lex with marked 15.0.6
 * (the version it bundles) without GFM, and match `(?:^|\s)@((?:[^\s\\]|\\ )+)` in every text token and in what
 * a closed HTML comment token leaves, skipping code. Path checks are left to the caller, Q7n's guard ZP among
 * them, which drops UNC, device and some network paths: the caller refuses every path with a leading separator.
 * It lists none for a text Claude Code skips (over 4 MiB, a marked error, a NUL in a path) or may skip (a NUL in a
 * path ZP may drop first, frontmatter that names `paths` or holds a `*` or a `\`, which Claude Code skips when the
 * value it expands nests itself or too deeply), and for one that takes more work than the kit spends on it (see
 * bounded-lexer.ts).
 */
export function memoryImports(text: string): string[] {
  return [...new Set(memoryImportList(text) ?? [])];
}

/**
 * Every `@` import {@link memoryImports} reads in a memory file's text, in order and with each repeat, so a caller
 * can count them; undefined where the kit cannot tell what Claude Code imports: frontmatter that may make it skip
 * the file, or a text that takes more work than the kit spends on it.
 */
export function memoryImportList(text: string): string[] | undefined {
  if (skipsMemoryFile(text) || !text.includes('@')) return [];
  const { frontmatter, body } = splitFrontmatter(text);
  if (frontmatter !== undefined && SKIPPED_FRONTMATTER.test(frontmatter)) return undefined;
  const lexed = lexedTokens(body);
  if (typeof lexed === 'string') return undefined;
  const found: FoundImport[] = [];
  walk(lexed.tokens, found);
  const paths = found.map(({ path }) => path);
  return paths.some((path) => path.includes('\0')) ? [] : paths;
}

/** An import Claude Code reads: its path as {@link memoryImports} gives it, and where the file writes it. */
export interface LocatedImport {
  readonly path: string;
  /** The word as written, from its `@` to the next white space no backslash escapes, such as `@docs/a.md#rules**`. */
  readonly raw: string;
  /** Counted from 1 in the whole file, with CRLF read as one line break. */
  readonly line: number;
  /**
   * Where its `@` is in the whole file with LF line ends, a byte-order mark counted, or undefined where marked rewrote
   * the text around it past finding: `raw` is then `@` and the path, and `line` where that text starts.
   */
  readonly offset: number | undefined;
}

/**
 * A memory file's imports, or why there are none to give. Claude Code surely skips a file whose `size` is over 4 MiB
 * or that holds a `nul` in an import path its guard lets through. The kit does not analyse a text past its `work` or
 * `depth` limit, which Claude Code may still read, nor one Claude Code may skip: `marked` fails on it, a `nul` is in
 * an absolute import path, which the guard may drop first, or its `paths` value nests itself (`nested-paths`).
 * `line` is the cause's, or 1 where the whole file is.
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

// marked drops the `\` of a `\]` or `\[` in a link's text, so that line is not found as it is, and the word is
// searched for with and without each `\`.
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

/** An import with the offset of its `@`, and, for its line where that is not found, of the text it is in. */
interface PlacedImport {
  readonly path: string;
  readonly offset: number | undefined;
  readonly near: number;
}

// One token's imports, in order. After a word that is not found, the token is not searched again, so that a text of
// many such words takes no longer.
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

// Each import once, in the file's order: a list item's text is matched both whole and by its inline tokens. The walk
// and the visit meet the tokens in the same order.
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
 * The imports {@link memoryImports} reads, each with its line and its word as written, or why there are none to give,
 * for doctor to report (#42). Unlike `memoryImports`, it reads the body under a frontmatter `paths`, as Claude Code
 * does, unless that value nests itself. `lex` lexes the body, for a caller that keeps its tokens.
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
  const certain = nuls.find(({ path }) => !path.startsWith('/'));
  if (certain !== undefined) return { kind: 'skipped', reason: 'nul', line: certain.line };
  const [possible] = nuls;
  return possible === undefined
    ? { kind: 'read', imports }
    : { kind: 'unanalysed', reason: 'nul', line: possible.line };
}
