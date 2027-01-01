import { withoutBom } from './text.js';

/** Claude Code skips a memory file larger than this many bytes, imports and all (reference §2.1). */
export const MEMORY_FILE_BYTES = 4_194_304;
const FRONTMATTER = /^(---\s*\n([\s\S]*?)---)\s*\n?/;

/** Whether Claude Code skips a memory file of this text for its size, so that none of its imports load. */
export function skipsMemoryFile(text: string): boolean {
  // A UTF-16 unit takes one to three bytes in UTF-8, so most lengths settle it without encoding the text.
  if (text.length * 3 <= MEMORY_FILE_BYTES) return false;
  if (text.length > MEMORY_FILE_BYTES) return true;
  return new TextEncoder().encode(text).byteLength > MEMORY_FILE_BYTES;
}

function frontmatterIn(body: string): RegExpExecArray | null {
  return body.includes('---', 3) ? FRONTMATTER.exec(body) : null;
}

/** The offset just after a memory file's frontmatter, or 0 without one; `body` has no byte-order mark. */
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
  const body = withoutBom(text);
  const match = frontmatterIn(body);
  return match === null ? { body: text } : { frontmatter: match[2] ?? '', body: body.slice(match[0].length) };
}
