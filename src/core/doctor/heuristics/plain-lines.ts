import { splitFrontmatter } from '../../memory-imports.js';
import type { CheckContext } from '../check-context.js';

/** A line of a memory file that Claude reads as text, not as code. */
export interface PlainLine {
  readonly text: string;
  readonly line: number;
  /** Whether the next line is indented deeper, so that it says more about this one. */
  readonly goesOn: boolean;
}

function indentOf(text: string): number {
  return text.length - text.trimStart().length;
}

/** The lines of a memory file outside its frontmatter, its code blocks and its comments; none where it was not read. */
export function plainLines({ graph, pieces }: CheckContext, path: string): PlainLine[] {
  const { lfText, reading } = graph.file(path);
  if (reading?.kind !== 'read') return [];
  const head = lfText.slice(0, lfText.length - splitFrontmatter(lfText).body.length).split('\n').length;
  const lines = lfText.split('\n');
  const left = new Set<number>();
  for (const { kind, text, line } of pieces(path)) {
    if (kind === 'code') text.split('\n').forEach((_text, index) => left.add(line + index));
  }
  let inComment = false;
  return lines.flatMap((text, index): PlainLine[] => {
    const line = index + 1;
    if (line < head || left.has(line)) return [];
    const starts = inComment || text.trimStart().startsWith('<!--');
    inComment = starts && !text.includes('-->');
    if (starts || text.trim() === '') return [];
    return [{ text, line, goesOn: indentOf(lines[line] ?? '') > indentOf(text) }];
  });
}
