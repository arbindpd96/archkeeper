import { type LexedText, lexedTokens, type LexRefusal } from './bounded-lexer.js';
import { type Segment, uncommentedSegments } from './imports.js';
import { nestedPathsOffset } from './nested-paths.js';
import { BYTE_ORDER_MARK, toLf } from './text.js';
import { linesAt, visitPlaced, type WalkedToken } from './token-places.js';

/** Claude Code 2.1.295 skips a memory file larger than this many bytes, imports and all (reference §2.1). */
const MEMORY_FILE_BYTES = 4_194_304;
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

function splitFrontmatter(text: string): SplitText {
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

// Where the import's `@` is in the source. marked drops the `\` of a `\]` in a link's text, so that line is not found
// as it is; the word is then searched for from the last import, with and without it.
function placeOf(source: string, path: string, known: number | undefined, last: number): number {
  if (known !== undefined && source.startsWith('@', known)) return known;
  const word = `@${path.replaceAll(' ', '\\ ')}`;
  const places = [word, word.replace(/[[\]]/g, String.raw`\$&`)].map((form) => source.indexOf(form, last));
  return places.find((place) => place !== -1) ?? last;
}

function writtenWord(source: string, offset: number, path: string): string {
  WRITTEN_WORD.lastIndex = offset;
  return WRITTEN_WORD.exec(source)?.[0] ?? `@${path}`;
}

// Each import once, in the file's order: a list item's text is matched both whole and by its inline tokens. The walk
// and the visit meet the tokens in the same order.
function placedImports(lexed: LexedText): LocatedImport[] {
  const found: FoundImport[] = [];
  walk(lexed.tokens, found);
  const placed = new Map<string, { readonly path: string; readonly offset: number }>();
  let next = 0;
  let last = 0;
  visitPlaced(lexed, (token, offsets) => {
    if (found[next]?.token !== token) return;
    const places = offsets();
    for (let own = found[next]; own?.token === token; own = found[next]) {
      const { index, path } = own;
      next += 1;
      last = placeOf(lexed.source, path, places[index], last);
      placed.set(`${String(last)} ${path}`, { path, offset: last });
    }
  });
  const sorted = [...placed.values()].sort((left, right) => left.offset - right.offset);
  const lines = linesAt(
    lexed.source,
    sorted.map(({ offset }) => offset),
  );
  return sorted.map(({ path, offset }, index) => ({
    path,
    raw: writtenWord(lexed.source, offset, path),
    line: lines[index] ?? 1,
  }));
}

/**
 * The imports {@link memoryImports} reads, each with its line and its word as written, or why there are none to give,
 * for doctor to report (#42). Unlike `memoryImports`, it reads the body under a frontmatter `paths`, as Claude Code
 * does, unless that value nests itself.
 */
export function locatedImports(text: string): LocatedImports {
  if (skipsMemoryFile(text)) return { kind: 'skipped', reason: 'size', line: 1 };
  const { frontmatter = '', body } = splitFrontmatter(text);
  const before = lineBreaks(text.slice(0, text.length - body.length));
  const nested = nestedPathsOffset(frontmatter);
  if (nested !== undefined) {
    const line = lineBreaks(text.slice(0, text.indexOf(frontmatter) + nested)) + 1;
    return { kind: 'unanalysed', reason: 'nested-paths', line };
  }
  const lexed = lexedTokens(body);
  if (typeof lexed === 'string') return { kind: 'unanalysed', reason: lexed, line: 1 };
  const imports = placedImports(lexed).map(({ path, raw, line }) => ({ path, raw, line: before + line }));
  const nuls = imports.filter(({ path }) => path.includes('\0'));
  const certain = nuls.find(({ path }) => !path.startsWith('/'));
  if (certain !== undefined) return { kind: 'skipped', reason: 'nul', line: certain.line };
  const [possible] = nuls;
  return possible === undefined
    ? { kind: 'read', imports }
    : { kind: 'unanalysed', reason: 'nul', line: possible.line };
}
