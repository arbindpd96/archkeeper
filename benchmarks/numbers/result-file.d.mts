/** One measured number. */
export interface NumberRow {
  readonly id: string;
  readonly value: number;
  /** How many there were to measure, when some of them could not be. */
  readonly of?: number;
  readonly unit: string;
  /** Whether every machine gets the same value. */
  readonly exact: boolean;
  /** Which projects it was measured on, as in "public projects". */
  readonly on?: string;
  /** The SHA-256 of the list of commands it was counted on. */
  readonly list?: string;
  /** Where a number comes from that this run did not measure. */
  readonly source?: string;
  /** For a count by Claude Code: what our own estimate was on that day. */
  readonly estimated?: number;
}

/** A file that differs after setup and removal, or a project that could not be measured. */
export interface NamedDifference {
  readonly project: string;
  readonly file?: string;
  readonly bytes?: number;
  readonly problem?: string;
}

/** What `benchmarks/results/numbers.json` holds. */
export interface NumbersResult {
  readonly kit: string;
  readonly commit: string;
  readonly date: string;
  readonly where: string;
  readonly rows: readonly NumberRow[];
  readonly differences: readonly NamedDifference[];
}

/** The machine in words, without its name: the system, or GitHub's with the number of its run. */
export declare function machine(env?: NodeJS.ProcessEnv): string;

/** The commit measured in `root`: that of the version's release while the kit's files are the same, else the current one. */
export declare function measuredCommit(version: string, root?: string): string;

/** The whole result: the kit's version and commit, the day, the machine, and the rows. */
export declare function resultOf(
  rows: readonly NumberRow[],
  differences: readonly NamedDifference[],
): NumbersResult;

/** Writes the result as JSON in this repository's format, which puts each number on a line of its own. */
export declare function writeResult(file: string, result: NumbersResult): Promise<void>;

/** Reads a result file, or throws saying what it lacks. */
export declare function readResult(file: string): NumbersResult;

/** Names every number that should be the same on any machine and is not. */
export declare function differencesBetween(stored: NumbersResult, measured: NumbersResult): string[];
