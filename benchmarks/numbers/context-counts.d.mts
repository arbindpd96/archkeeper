import type { NumberRow } from './result-file.mjs';

/** The stored tokens of each size, as Claude Code itself counted them. */
export declare function contextRows(file?: string): NumberRow[];

/** Names each size whose estimate is over 5% away from that on the day Claude Code counted it. */
export declare function movedSinceCount(
  rows: readonly Pick<NumberRow, 'id' | 'value' | 'estimated'>[],
): string[];
