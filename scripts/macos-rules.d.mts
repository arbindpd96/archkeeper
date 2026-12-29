/** The macOS jobs of platforms.yml, as GitHub names them after the calling job's own name. */
export declare const MACOS_JOBS: readonly string[];

/** A job as GitHub's REST API lists it, with the fields the verdict reads. */
export interface ListedJob {
  readonly name: string;
  readonly status: string;
  readonly conclusion: string | null;
  readonly runner_id: number | null;
  readonly steps?: readonly unknown[];
}

/** What a macOS job counts as: `no-machine` is excused, `wait` is not decided yet. */
export interface MacosJobResult {
  readonly name: string;
  readonly verdict: 'pass' | 'fail' | 'wait' | 'no-machine';
  readonly detail: string;
}

/** Says why a pull request must pass on macOS, from what it changes and never from its title or labels, or undefined. */
export declare function whyMacosIsRequired(change: {
  readonly files: readonly string[];
  readonly versionBefore: unknown;
  readonly versionAfter: unknown;
}): string | undefined;

/**
 * Judges the macOS jobs called by `caller` in GitHub's list of a run's jobs. Only a job that never got a machine is
 * excused, and once `timeUp` is true one still waiting for it; a job that has started is always waited for.
 */
export declare function judgeMacosJobs(
  jobs: readonly ListedJob[],
  options: { readonly caller: string; readonly timeUp: boolean },
): { readonly results: readonly MacosJobResult[]; readonly state: 'pass' | 'fail' | 'wait' };
