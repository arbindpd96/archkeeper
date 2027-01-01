import { type CheckContext, filesWithin, isMemoryFile } from '../check-context.js';
import { MAX_HOPS } from '../load-graph.js';
import { LIST_MARKER, type PlainLine, plainLines } from './plain-lines.js';

/** A paragraph, list item, heading or table row of a memory file, with the lines it is wrapped over joined. */
export interface Paragraph {
  readonly text: string;
  /** The line of the file that a place in the text is on. */
  readonly lineAt: (offset: number) => number;
  /** What it stands under: the item a nested item belongs to, what is above a list, or else the paragraph before. */
  readonly intro: string;
  /** Whether a list, a code block or deeper text comes next, so that it says more about this one. */
  readonly goesOn: boolean;
}

/** A file written for Claude, with its paragraphs. */
export interface MemoryText {
  readonly file: string;
  readonly paragraphs: readonly Paragraph[];
}

interface Block {
  /** The line of the file it starts on; its other lines follow without a gap. */
  readonly first: number;
  readonly lines: PlainLine[];
  readonly indent: number;
  readonly isItem: boolean;
}

const ITEM = new RegExp(String.raw`^[\s>]*${LIST_MARKER}\s`);
/** A heading or a table row, which never goes on in the next line. */
const ONE_LINE = /^[\s>]*(?:#{1,6}\s|\|)/;

function blocksOf(lines: readonly PlainLine[]): Block[] {
  const blocks: Block[] = [];
  let last: PlainLine | undefined;
  for (const one of lines) {
    const isItem = ITEM.test(one.text);
    const isApart = last?.line !== one.line - 1 || ONE_LINE.test(last.text) || ONE_LINE.test(one.text);
    if (isApart || isItem) {
      const indent = one.text.length - one.text.trimStart().length;
      blocks.push({ first: one.line, lines: [one], indent, isItem });
    } else blocks.at(-1)?.lines.push(one);
    last = one;
  }
  return blocks;
}

function joined({ lines }: Block): Pick<Paragraph, 'text' | 'lineAt'> {
  const starts: { readonly from: number; readonly line: number }[] = [];
  let length = 0;
  const parts = lines.map(({ text, line }) => {
    const part = text.trim();
    starts.push({ from: length, line });
    length += part.length + 1;
    return part;
  });
  return {
    text: parts.join(' '),
    lineAt: (offset) => starts.findLast(({ from }) => from <= offset)?.line ?? 1,
  };
}

/** Gives what each block stands under, when called with the blocks in their order. */
function introReader(): (block: Block, text: string) => string {
  let above: { readonly block: Block; readonly text: string }[] = [];
  return (block, text) => {
    if (block.isItem) above = above.filter((one) => !one.block.isItem || one.block.indent < block.indent);
    const intro = above.at(-1)?.text ?? '';
    above = [...(block.isItem ? above : []), { block, text }];
    return intro;
  };
}

/** A part of a file that one writer wrote: a kit block, or the user's text up to the next one. */
interface Section {
  readonly lines: PlainLine[];
  /** The line after its last. */
  readonly end: number;
}

// The user's text and the kit's stand under one another by chance, so neither introduces or goes on in the other.
function sectionsOf(context: CheckContext, path: string, end: number): Section[] {
  const markers = context.blocks(path).flatMap(({ from, to }) => [from, to]);
  const sections = [...markers, end].map((one): Section => ({ lines: [], end: one }));
  let at = 0;
  for (const one of plainLines(context, path)) {
    while (at < sections.length - 1 && one.line >= (sections[at]?.end ?? end)) at += 1;
    sections[at]?.lines.push(one);
  }
  return sections;
}

function goesOn(written: readonly string[], block: Block, next: Block | undefined, end: number): boolean {
  if (next !== undefined && (next.indent > block.indent || (next.isItem && !block.isItem))) return true;
  const between = written.slice(block.first + block.lines.length - 1, (next?.first ?? end) - 1);
  // A line between the two that is not empty is of a code block or a comment.
  return between.some((line) => line.trim() !== '');
}

function paragraphsOf(context: CheckContext, path: string): Paragraph[] {
  const written = context.graph.file(path).lfText.split('\n');
  return sectionsOf(context, path, written.length + 1).flatMap(({ lines, end }) => {
    const blocks = blocksOf(lines);
    const introOf = introReader();
    return blocks.map((block, index) => {
      const own = joined(block);
      const next = blocks[index + 1];
      return { ...own, intro: introOf(block, own.text), goesOn: goesOn(written, block, next, end) };
    });
  });
}

/** The files written for Claude that a session may load, with their paragraphs outside code and comments. */
export function memoryTexts(context: CheckContext): MemoryText[] {
  return filesWithin(context, MAX_HOPS)
    .filter(({ path }) => isMemoryFile(context, path))
    .map(({ path }) => ({ file: path, paragraphs: paragraphsOf(context, path) }));
}
