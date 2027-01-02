/** What the kit does with one command line. */
export type LineVerdict = 'passes' | 'asks' | 'refused' | 'fixedRule';

/** The built hooks to ask, and the project whose settings and folder they see. */
export interface GuardSetup {
  readonly hooksDir: string;
  readonly project: string;
}

/** The folders of a session that ran on another computer. */
export interface SessionFolders {
  readonly home: string;
  readonly project: string;
  readonly cwd: string;
}

/** How many lines got each verdict; `refused` includes `fixedRule`, so the first three add up to `total`. */
export interface VerdictCounts {
  readonly total: number;
  readonly passes: number;
  readonly asks: number;
  readonly refused: number;
  readonly fixedRule: number;
}

/** The version of the kit in a folder that holds its `package.json` and `dist/`. */
export declare function kitVersion(kit: string): string;

/** Sets up a throwaway project with that kit's own `init`; it goes when this process ends. */
export declare function kitProject(kit: string): GuardSetup;

/** The commands a project's fixed rules refuse, such as `rm -rf`. */
export declare function fixedRulesOf(project: string): string[];

/** What a person meets on one command line, in a session's folders when they are given. No line is run. */
export declare function lineVerdict(
  line: string,
  setup: GuardSetup & { readonly rules: readonly string[]; readonly session?: SessionFolders },
): Promise<LineVerdict>;

/** Does some work for each item, a few at once, and returns the results in the order of the items. */
export declare function forEachOf<Item, Result>(
  items: readonly Item[],
  work: (item: Item, index: number) => Promise<Result>,
): Promise<Result[]>;

/** What the kit does with each command line, in the order given. No line is run. */
export declare function verdictsOf(lines: readonly string[], setup: GuardSetup): Promise<LineVerdict[]>;

/** Counts verdicts. */
export declare function countsOf(verdicts: readonly LineVerdict[]): VerdictCounts;
