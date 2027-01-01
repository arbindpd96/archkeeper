import { splitFrontmatter } from '../memory-frontmatter.js';
import { extentOf, linesAt, type Span, visitPlaced, type WalkedToken } from '../token-places.js';
import { LIST_MARKER } from './heuristics/plain-lines.js';
import type { MemoryFile } from './memory-file.js';

/** Text of a memory file that may name a path or a command. */
export interface Piece {
  /** `prose` holds only the lines that are plain text from end to end, each other one as an empty line. */
  readonly kind: 'span' | 'link' | 'code' | 'prose';
  readonly text: string;
  /** The line its first line is on. */
  readonly line: number;
  /** The language of a code block's fence. */
  readonly lang: string;
  /** Where it stands in the file's text with LF line ends. */
  readonly place: Span;
}

interface Found extends Span {
  readonly kind: Piece['kind'];
  readonly token: WalkedToken;
}

const KINDS: Readonly<Record<string, Piece['kind']>> = {
  codespan: 'span',
  link: 'link',
  code: 'code',
  text: 'prose',
};
const LINE_START = new RegExp(String.raw`^[\s>]*(?:${LIST_MARKER}\s+)?`);
const COMMAND = /\b(?:npm|node|sh|uv|npx|tsx|python3?)\b|\.\//;

// Working out where a text stands takes time, so plain text counts only where it could name a command.
function kindOf({ type, text = '', tokens }: WalkedToken): Piece['kind'] | undefined {
  return type === 'text' && (tokens !== undefined || !COMMAND.test(text)) ? undefined : KINDS[type];
}

function textOf({ kind, token }: Found, sourceLines: readonly string[]): string {
  const { text = '', href = '' } = token;
  if (kind === 'link') return href;
  if (kind === 'span') return text;
  if (kind === 'code') return sourceLines.map((line) => line.replace(/^[\s>]*/, '')).join('\n');
  const written = text.trimStart().split('\n');
  return sourceLines
    .map((line, index) => (line.replace(LINE_START, '').trim() === written[index]?.trim() ? line : ''))
    .map((line) => line.replace(LINE_START, ''))
    .join('\n');
}

/** The code, links and plain lines of a memory file, in its order; none where its Markdown was not analysed. */
export function piecesOf({ text, lfText, reading, lex }: MemoryFile): Piece[] {
  const lexed = reading?.kind === 'read' ? lex(splitFrontmatter(text).body) : 'marked';
  if (typeof lexed === 'string') return [];
  const found: Found[] = [];
  visitPlaced(lexed, (token, offsets, span) => {
    const kind = kindOf(token);
    if (kind !== undefined) found.push({ kind, token, ...extentOf(offsets(), span) });
  });
  found.sort((left, right) => left.from - right.from);
  const inFile = (inBody: number): number => lfText.length - lexed.source.length + inBody;
  const starts = linesAt(
    lfText,
    found.map(({ from }) => inFile(from)),
  );
  const lines = lfText.split('\n');
  return found.map((one, index) => {
    const line = starts[index] ?? 1;
    const count = lexed.source.slice(one.from, one.to).trimEnd().split('\n').length;
    const own = one.kind === 'code' || one.kind === 'prose' ? lines.slice(line - 1, line - 1 + count) : [];
    const place = { from: inFile(one.from), to: inFile(one.to) };
    return { kind: one.kind, text: textOf(one, own), line, lang: one.token.lang ?? '', place };
  });
}
