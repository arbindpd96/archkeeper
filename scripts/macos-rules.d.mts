/** The macOS jobs of platforms.yml, as GitHub names them after the calling job's own name. */
export declare const MACOS_JOBS: readonly string[];

/** A job as GitHub's REST API lists it, with the fields the verdict reads. */
export interface ListedJob {
  readonly name: string;
  readonly run_attempt: number;
  readonly status: string;
  readonly conclusion: string | null;
  readonly runner_id: number | null;
  readonly steps?: readonly unknown[];
  readonly check_run_url?: string;
  /** The messages GitHub left on the job, which the list itself does not hold. */
  readonly annotations?: readonly string[];
}

/** Whether a job was cancelled before it got a machine, by GitHub or by somebody: only its annotations say by whom. */
export declare function endedWithoutMachine(job: ListedJob): boolean;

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
 * Judges the macOS jobs called by `caller` in this `attempt` of a run, from GitHub's list of the jobs of every attempt.
 * Only a job without a machine is excused, once `timeUp` is true also one still waiting for it, and never when somebody
 * cancelled it or it failed the last time it had one; a job that has started is always waited for.
 */
export declare function judgeMacosJobs(
  jobs: readonly ListedJob[],
  options: { readonly caller: string; readonly attempt: number; readonly timeUp: boolean },
): { readonly results: readonly MacosJobResult[]; readonly state: 'pass' | 'fail' | 'wait' };
