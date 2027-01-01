import { splitFrontmatter } from '../../memory-frontmatter.js';
import type { CheckContext } from '../check-context.js';

/** A line of a memory file that Claude reads as text, not as code. */
export interface PlainLine {
  readonly text: string;
  readonly line: number;
}

/** The source of a pattern for the sign that starts a list item, such as `-` or `1.`, without the space after it. */
export const LIST_MARKER = String.raw`(?:[-*+]|\d{1,9}[.)])`;

const MARKED = new RegExp(String.raw`^${LIST_MARKER}\s+`);

/** A line without the marker of the list item it starts; any other line as it is. */
export function withoutMarker(line: string): string {
  return line.replace(MARKED, '');
}

/** The lines of a memory file outside its frontmatter, its code blocks and its comments; none where it was not read. */
export function plainLines({ graph, pieces }: CheckContext, path: string): PlainLine[] {
  const { lfText, reading } = graph.memoryFile(path);
  if (reading?.kind !== 'read') return [];
  const head = lfText.slice(0, lfText.length - splitFrontmatter(lfText).body.length).split('\n').length;
  const left = new Set<number>();
  for (const { kind, text, line } of pieces(path)) {
    if (kind === 'code') text.split('\n').forEach((_text, index) => left.add(line + index));
  }
  let inComment = false;
  return lfText.split('\n').flatMap((text, index): PlainLine[] => {
    const line = index + 1;
    if (line < head || left.has(line)) return [];
    const starts = inComment || text.trimStart().startsWith('<!--');
    inComment = starts && !text.includes('-->');
    return starts || text.trim() === '' ? [] : [{ text, line }];
  });
}
