import type { GuardSetup, LineVerdict, VerdictCounts } from './guard-verdicts.mjs';

/** A command behind a public accident, as its report gives it. */
export interface Accident {
  readonly command: string;
  readonly source: string;
  readonly date: string;
}

/** Reads a list and the SHA-256 of its bytes; throws when an entry lacks a field. */
export declare function readAccidents(file: string): {
  readonly entries: readonly Accident[];
  readonly sha256: string;
};

/** Judges the command of every accident with a kit, by default this checkout's build, or in a project that is ready. */
export declare function accidents(
  entries: readonly Accident[],
  options?: { readonly kit?: string; readonly setup?: GuardSetup },
): Promise<{
  readonly counts: VerdictCounts;
  readonly lines: readonly (Accident & { readonly verdict: LineVerdict })[];
}>;
