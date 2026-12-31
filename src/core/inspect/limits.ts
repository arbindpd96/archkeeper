/** How much of a hostile folder one run reads and shows (ADR-0020, R4 and R8). JSON nesting is capped by `parseJson`. */
export interface InspectLimits {
  /** Bytes of one configuration file. */
  readonly fileBytes: number;
  /** Bytes of all configuration files together. */
  readonly totalBytes: number;
  /** Entries the walk meets, and again the entries met below configuration folders such as `.claude/skills`. */
  readonly entries: number;
  /** Names in the targets of all links followed, so that links of thousands of names cannot use up the time. */
  readonly linkNames: number;
  /** Levels of folders entered below the inspected one. */
  readonly depth: number;
  /** Characters of a path within the folder; macOS takes no longer one, and 50,000 of them must fit in memory. */
  readonly pathLength: number;
  /** Findings of one kind that are listed; the rest are counted. */
  readonly listed: number;
  /** Characters shown of one piece of the folder's text. */
  readonly shown: number;
}

const MIB = 1024 * 1024;

/** The caps of a real run; tests lower them, so that none has to build 50,000 files. */
export const INSPECT_LIMITS: InspectLimits = {
  fileBytes: MIB,
  totalBytes: 32 * MIB,
  entries: 50_000,
  linkNames: 500_000,
  depth: 64,
  pathLength: 1024,
  listed: 100,
  shown: 200,
};
