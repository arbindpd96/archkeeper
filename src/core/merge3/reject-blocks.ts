import { parseBlocks } from '../blocks-file.js';
import type { MarkerBrand } from '../markers.js';
import type { PlacedConflict } from './merged-text.js';
import type { Rejected } from './reject-text.js';

function lineCount(text: string): number {
  return text.split('\n').length - 1;
}

/**
 * The conflicts kept out of a file's blocks, each with its block id.
 * `byBlock` counts lines from the top of a block; the result counts them from the top of `text`, the written file.
 */
export function rejectedInFile(
  path: string,
  text: string,
  brand: MarkerBrand,
  byBlock: ReadonlyMap<string, readonly PlacedConflict[]>,
): Rejected[] {
  let above = 0;
  return parseBlocks(path, text, brand).parts.flatMap((part) => {
    if (part.kind === 'text') {
      above += lineCount(part.text);
      return [];
    }
    const start = above + lineCount(part.begin);
    above = start + lineCount(part.body) + lineCount(part.end);
    return (byBlock.get(part.id) ?? []).map(({ line, conflict }) => ({
      line: start + line,
      conflict,
      block: part.id,
    }));
  });
}
