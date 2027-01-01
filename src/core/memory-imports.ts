import { lexedTokens } from './bounded-lexer.js';
import { type Segment, uncommentedSegments } from './imports.js';
import { skipsMemoryFile, splitFrontmatter } from './memory-frontmatter.js';
import type { WalkedToken } from './token-places.js';

// Claude Code skips a file whose `paths` value nests itself or too deeply (reference §2.1). Nesting itself takes an
// alias, and a backslash escape could spell the key another way.
const SKIPPED_FRONTMATTER = /paths|[*\\]/;
const IMPORT = /(?:^|\s)@((?:[^\s\\]|\\ )+)/g;
const SYMBOLS_ONLY = /^[#%^&*()]+/;
const PATH_START = /^[a-zA-Z0-9._-]/;

/** The Claude Code version whose import grammar the kit ports, which doctor prints with its findings. */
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

// What an HTML token that opens with a closed comment leaves once its comments are cut out. The pattern Claude Code
// uses rescans the text from each unclosed `<!--`; `uncommentedSegments` gives the same in linear time.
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
 * The `@` imports Claude Code reads in a memory file (reference §2.1), or none where it may skip the file.
 * The caller checks the paths: it has to refuse each one that starts with a separator.
 */
export function memoryImports(text: string): string[] {
  return [...new Set(memoryImportList(text) ?? [])];
}

/**
 * The imports of {@link memoryImports} in order and with each repeat, so that a caller can count them.
 * Undefined where the kit cannot tell what Claude Code imports.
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
