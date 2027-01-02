/** What a person meets with one version of the kit on the list. The counts are `null` until the list is counted. */
export interface KitCounts {
  readonly version: string;
  /** The SHA-256 of the guard's file, which shows that it is the published one. */
  readonly guardSha256: string | null;
  readonly passes: number | null;
  readonly asks: number | null;
  /** Every blocked command, so that the three add up to the list. */
  readonly refused: number | null;
  /** How many of the blocked ones only a fixed rule of the settings refuses. */
  readonly fixedRule: number | null;
}

/** What `benchmarks/agent-commands/result.json` holds: numbers, and no command. */
export interface TypedCommandsResult {
  readonly date: string | null;
  readonly list: { readonly sha256: string; readonly commands: number; readonly projects: number };
  /** The older version first. */
  readonly kits: readonly KitCounts[];
}

/** Reads the result file; counts that do not add up throw. */
export declare function readTypedResult(file: string): TypedCommandsResult;

/** Writes the result file in this repository's format. */
export declare function writeTypedResult(file: string, result: TypedCommandsResult): Promise<void>;

/** Says why a list may not be counted now, or nothing when it may. The second list is counted once. */
export declare function whyNotCount(
  result: TypedCommandsResult,
  count: { readonly sha256: string; readonly versions: readonly string[]; readonly write: boolean },
): string | undefined;
