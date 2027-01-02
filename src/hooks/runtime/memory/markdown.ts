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

/** Each `##` section with its title in lower case and its trimmed text, which ends at the next `#` or `##` heading. */
export function sections(markdown: string): { readonly title: string; readonly text: string }[] {
  const lines = markdown.split('\n');
  const headings = markdownHeadings(lines).filter(({ level }) => level <= 2);
  return headings.flatMap(({ level, line, title }, index) => {
    const text = lines.slice(line + 1, headings[index + 1]?.line).join('\n');
    return level === 2 ? [{ title: title.toLowerCase(), text: text.trim() }] : [];
  });
}

/** The text of the first section whose title starts with `title`, in any case. Undefined when there is none. */
export function sectionText(markdown: string, title: string): string | undefined {
  return sections(markdown).find((section) => section.title.startsWith(title.toLowerCase()))?.text;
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
