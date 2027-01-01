import { withoutComments } from '../../../core/imports.js';
import { markdownHeadings } from '../../../core/markdown-headings.js';
import { toLf } from '../../../core/text.js';

/** The marker that starts a top-level list item, with the blank after it. */
export const LIST_ITEM = /^(?:[-*+]|\d{1,9}[.)])[ \t]/;

/**
 * Markdown as the memory hooks read it, with LF line endings and no HTML comments.
 * Claude Code strips those comments from CLAUDE.md, but not from the context a hook adds.
 */
export function readableMarkdown(text: string): string {
  return withoutComments(toLf(text));
}

/**
 * The trimmed text under the first `##` heading whose title starts with `title`, in any case.
 * It ends at the next `#` or `##` heading. Undefined when there is no such heading.
 */
export function sectionText(markdown: string, title: string): string | undefined {
  const lines = markdown.split('\n');
  const headings = markdownHeadings(lines);
  const wanted = title.toLowerCase();
  const at = headings.findIndex(
    (heading) => heading.level === 2 && heading.title.toLowerCase().startsWith(wanted),
  );
  const start = headings[at];
  if (start === undefined) return undefined;
  const next = headings.slice(at + 1).find((heading) => heading.level <= 2);
  return lines
    .slice(start.line + 1, next?.line)
    .join('\n')
    .trim();
}

/** The last `count` top-level list items of a section, each with the lines that continue it, and how many it has. */
export function lastItems(text: string, count: number): { readonly items: string[]; readonly total: number } {
  const items: string[][] = [];
  for (const line of text.split('\n')) {
    if (LIST_ITEM.test(line)) items.push([line]);
    else if (line.trim() !== '') items.at(-1)?.push(line);
  }
  return { items: items.slice(-count).map((lines) => lines.join('\n')), total: items.length };
}
