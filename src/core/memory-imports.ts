import { lexedTokens } from './bounded-lexer.js';
import { type Segment, uncommentedSegments } from './imports.js';
import { skipsMemoryFile, splitFrontmatter } from './memory-frontmatter.js';
import type { WalkedToken } from './token-places.js';

// Claude Code expands a frontmatter's `paths` recursively, so a self-referential value, which takes a YAML alias, or
// a deeply nested one overflows its stack and it skips the file. A backslash escape could spell either in a key.
const SKIPPED_FRONTMATTER = /paths|[*\\]/;
const IMPORT = /(?:^|\s)@((?:[^\s\\]|\\ )+)/g;
const SYMBOLS_ONLY = /^[#%^&*()]+/;
const PATH_START = /^[a-zA-Z0-9._-]/;

/** The Claude Code version whose import grammar the kit ports, which doctor prints with its findings (#42). */
export const IMPORT_GRAMMAR_VERSION = '2.1.295';

/** An import the walk found, as Claude Code reads it, with where its `@` is in the `writtenText` of its token. */
export interface FoundImport {
  readonly token: WalkedToken;
  readonly index: number;
  readonly path: string;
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

/** Adds each import in these tokens, and in the tokens they hold, to `found`, in the order they are read. */
export function walk(tokens: readonly WalkedToken[], found: FoundImport[]): void {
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
