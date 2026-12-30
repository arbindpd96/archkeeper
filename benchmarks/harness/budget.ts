// Claude Code checks its own cost cap between API calls, so a run can end above it; each run reserves twice its cap.
const RESERVE_FACTOR = 2;
const RUNS_PER_PAIR = 2;

/**
 * The highest cap one benchmark accepts, whatever is typed. PROPOSED, not yet approved: the owner sets it (#60).
 * Each start of the workflow gets a new cap, so a hard limit at the provider is still needed.
 */
export const MAX_CAP_USD = 50;

/** The most the benchmark may spend, and the cap each run gets as `--max-budget-usd`. */
export interface Limits {
  readonly capUsd: number;
  readonly perRunUsd: number;
}

/** Tracks what a benchmark has spent against its hard cap. */
export interface Budget {
  /** Whether this many more runs fit, even if each ends at twice its own cap. */
  readonly canStart: (runs: number) => boolean;
  /**
   * Adds a run's cost and returns what was added. A failed session, or one that names no cost, is charged the most
   * a run may take. After a session that ended well but named no cost, no further run fits.
   */
  readonly charge: (costUsd: number | undefined, failed: boolean) => number;
  readonly spentUsd: () => number;
  readonly isKnown: () => boolean;
}

const isAmount = (value: number): boolean => Number.isFinite(value) && value > 0;

function assertLimits({ capUsd, perRunUsd }: Limits): void {
  if (!isAmount(capUsd) || !isAmount(perRunUsd)) {
    throw new RangeError('The budget cap and the cap per run must be positive amounts in US dollars.');
  }
  if (capUsd > MAX_CAP_USD) {
    throw new RangeError(`The budget cap may be at most US$${String(MAX_CAP_USD)}, not ${String(capUsd)}.`);
  }
  const factor = RESERVE_FACTOR * RUNS_PER_PAIR;
  if (perRunUsd * factor > capUsd) {
    throw new RangeError(`The cap must be at least ${String(factor)} times the cap per run.`);
  }
}

/** Starts a budget; throws unless both limits are positive, the cap is allowed and a run of each arm fits. */
export function createBudget(limits: Limits): Budget {
  assertLimits(limits);
  const reserve = limits.perRunUsd * RESERVE_FACTOR;
  let spent = 0;
  let known = true;
  return {
    canStart: (runs) => known && spent + runs * reserve <= limits.capUsd,
    charge: (costUsd, failed) => {
      const cost = costUsd !== undefined && Number.isFinite(costUsd) && costUsd >= 0 ? costUsd : undefined;
      if (cost === undefined && !failed) known = false;
      const charged = cost === undefined || failed ? Math.max(reserve, cost ?? 0) : cost;
      spent += charged;
      return charged;
    },
    spentUsd: () => spent,
    isKnown: () => known,
  };
}
