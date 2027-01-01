import { type BlockPart, type BlocksFile, parseBlocks } from '../blocks-file.js';
import type { Brand } from '../brand.js';
import { MergeError } from '../errors.js';
import type { LocatedImport } from '../located-imports.js';
import { BYTE_ORDER_MARK } from '../text.js';

/** Where a draft's `old` is in a text, and the text with `new` in its place. */
export interface Placed {
  readonly start: number;
  readonly end: number;
  readonly after: string;
}

/** A text with its CRLF line ends as LF. */
export function withLf(text: string): string {
  return text.replaceAll('\r\n', '\n');
}

function blocksOf(file: string, text: string, brand: Brand): BlocksFile | undefined {
  try {
    return parseBlocks(file, text, brand);
  } catch (error) {
    if (error instanceof MergeError) return undefined;
    throw error;
  }
}

function kitBlocksIn({ parts }: BlocksFile): BlockPart[] {
  return parts.filter((part) => part.kind === 'block');
}

/** Where a kit block is in its file's text, marker lines included. */
interface BlockSpan {
  readonly id: string;
  readonly from: number;
  readonly to: number;
}

function blockSpans({ bom, parts }: BlocksFile): BlockSpan[] {
  const spans: BlockSpan[] = [];
  let from = bom ? BYTE_ORDER_MARK.length : 0;
  for (const part of parts) {
    const text = part.kind === 'text' ? part.text : part.begin + part.body + part.end;
    const to = from + text.length;
    if (part.kind === 'block') spans.push({ id: part.id, from, to });
    from = to;
  }
  return spans;
}

/** Whether two texts of a file have the same kit blocks, byte for byte; false where markers do not pair up. */
export function sameKitBlocks(file: string, [one, other]: readonly [string, string], brand: Brand): boolean {
  const [before, after] = [blocksOf(file, one, brand), blocksOf(file, other, brand)];
  if (before === undefined || after === undefined) return false;
  return JSON.stringify(kitBlocksIn(before)) === JSON.stringify(kitBlocksIn(after));
}

/** Why a change may not be made for the kit blocks of its file, worded to follow "the draft". */
export function blockProblem(file: string, text: string, placed: Placed, brand: Brand): string | undefined {
  const before = blocksOf(file, text, brand);
  if (before === undefined) {
    return 'is for a file whose kit markers do not pair up, which a person has to repair';
  }
  if (blockSpans(before).some(({ from, to }) => placed.start < to && placed.end > from)) {
    return "changes text between the kit's markers, or a marker line";
  }
  return sameKitBlocks(file, [text, placed.after], brand) ? undefined : 'adds or breaks a kit marker';
}

/** Those of a text's imports that Claude Code reads in a kit block, each named by its place in its block. */
export function kitImports(
  file: string,
  text: string,
  imports: readonly LocatedImport[],
  brand: Brand,
): Set<string> {
  // The offsets of imports count LF line ends.
  const blocks = blocksOf(file, withLf(text), brand);
  const spans = blocks === undefined ? [] : blockSpans(blocks);
  return new Set(
    spans.flatMap(({ id, from, to }) =>
      imports.flatMap(({ path, offset }) =>
        offset !== undefined && offset >= from && offset < to
          ? [`${id} ${String(offset - from)} ${path}`]
          : [],
      ),
    ),
  );
}
