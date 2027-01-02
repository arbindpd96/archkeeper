import type { GuardSetup } from './guard-verdicts.mjs';
import type { NumberRow } from './result-file.mjs';

/** Counts the commands behind accidents, by default with this checkout's build, and adds the two fixed numbers. */
export declare function accidentRows(options?: {
  readonly kit?: string;
  readonly setup?: GuardSetup;
  readonly file?: string;
}): Promise<NumberRow[]>;

/** The stored counts of the commands Claude Code typed, and none before they are counted. */
export declare function typedRows(file?: string): NumberRow[];
