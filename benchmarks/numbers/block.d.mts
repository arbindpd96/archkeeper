import type { TypedCommandsResult } from '../agent-commands/result.mjs';
import type { NumbersResult } from './result-file.mjs';

/** One row of the table: what was measured, the number and what it means for the reader. */
export interface MeasuredRow {
  readonly what: string;
  readonly measured: string;
  readonly means: string;
}

/** What was measured, each with its number and a sentence on what it means. Without `typed` its row is left out. */
export declare function measuredRows(result: NumbersResult, typed?: TypedCommandsResult): MeasuredRow[];

/** The rows as text for a terminal, without Markdown. */
export declare function terminalText(result: NumbersResult): string;

/** The README's block, from its begin mark to its end mark, out of the result files alone. */
export declare function readmeBlock(result: NumbersResult, typed?: TypedCommandsResult): string;

/** Puts the block where the text has its marks; returns undefined for a text without them. */
export declare function withBlock(text: string, block: string): string | undefined;
