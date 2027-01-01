import { lexedTokens } from '../bounded-lexer.js';
import { splitFrontmatter } from '../memory-frontmatter.js';
import { toLf } from '../text.js';
import { extentOf, linesAt, type Span, visitPlaced } from '../token-places.js';
import { isUpdateMarker } from './conflict-text.js';

/** A run of lines of a text, from its first to its last, both counted from 1. */
export interface LineRange {
  readonly first: number;
  readonly last: number;
}

function codeBlocks(text: string, lex: typeof lexedTokens): LineRange[] {
  const lexed = lex(splitFrontmatter(text).body);
  if (typeof lexed === 'string') return [];
  const spans: Span[] = [];
  visitPlaced(lexed, ({ type }, offsets, span) => {
    if (type === 'code') spans.push(extentOf(offsets(), span));
  });
  spans.sort((left, right) => left.from - right.from);
  const lfText = toLf(text);
  const above = lfText.length - lexed.source.length;
  const starts = linesAt(
    lfText,
    spans.map(({ from }) => above + from),
  );
  return spans.map(({ from, to }, index) => {
    const first = starts[index] ?? 1;
    const count = lexed.source.slice(from, to).trimEnd().split('\n').length;
    return { first, last: first + count - 1 };
  });
}

/**
 * Tells an example from a conflict that waits for the user, for `update` and `doctor` alike: a code block of the
 * Markdown `text` shows all of it, and its last line is not one that only update writes. `lex` lexes the text, for a
 * caller that keeps its tokens.
 */
export function exampleTest(text: string, lex = lexedTokens): (conflict: LineRange) => boolean {
  const lines = toLf(text).split('\n');
  const code = codeBlocks(text, lex);
  return ({ first, last }) =>
    !isUpdateMarker(lines[last - 1] ?? '') &&
    code.some((block) => block.first <= first && last <= block.last);
}
