import { bodyLines } from './merge-text.js';

// Two files can have a heading, a code fence or a line such as "Tell the user." in common by chance.
const LEAST_WORDS = 4;
const WORD = /[\p{L}\p{N}]+/gu;
const HEADING = /^#{1,6}(?:\s|$)/;
const LIST_MARKER = /^(?:[-*+]|\d+[.)])\s+/;

// A step that only moved to another number is still the kit's line.
function tellingLines(text: string): string[] {
  return bodyLines(text)
    .map((line) => line.trim())
    .filter((line) => !HEADING.test(line))
    .map((line) => line.replace(LIST_MARKER, ''))
    .filter((line) => (line.match(WORD)?.length ?? 0) >= LEAST_WORDS);
}

/**
 * Whether a Markdown file at a kit path is the user's own rather than the kit's with edits: no line of the kit's `base`
 * is left in its body. Only a line of four words or more counts, and no heading or frontmatter, so in doubt the file is
 * the user's. The lock cannot tell, since a sidecar the user settled moves its base to the kit version (ADR-0014).
 */
export function isOwnText(base: string, yours: string): boolean {
  const kit = new Set(tellingLines(base));
  return !tellingLines(yours).some((line) => kit.has(line));
}
