// Claude Code checks its own cost cap between API calls, so a run can end above it; each run reserves twice its cap.
const RESERVE_FACTOR = 2;

/** The most the benchmark may spend, and the cap each run gets as `--max-budget-usd`. */
export interface Limits {
  readonly capUsd: number;
  readonly perRunUsd: number;
}

/** Tracks what a benchmark has spent against its hard cap. */
export interface Budget {
  /** Whether another run fits, even one that ends at twice its own cap. */
  readonly canStart: () => boolean;
  /** Adds a finished run's cost. After a cost nobody knows, no further run fits. */
  readonly charge: (costUsd: number | undefined) => void;
  readonly spentUsd: () => number;
  readonly isKnown: () => boolean;
}

const isAmount = (value: number): boolean => Number.isFinite(value) && value > 0;

/** Starts a budget; throws unless both limits are positive and at least one run fits. */
export function createBudget({ capUsd, perRunUsd }: Limits): Budget {
  if (!isAmount(capUsd) || !isAmount(perRunUsd)) {
    throw new RangeError('The budget cap and the cap per run must be positive amounts in US dollars.');
  }
  const reserve = perRunUsd * RESERVE_FACTOR;
  if (reserve > capUsd) {
    throw new RangeError(`The cap must be at least ${String(RESERVE_FACTOR)} times the cap per run.`);
  }
  let spent = 0;
  let known = true;
  return {
    canStart: () => known && spent + reserve <= capUsd,
    charge: (costUsd) => {
      if (costUsd === undefined || !Number.isFinite(costUsd) || costUsd < 0) known = false;
      else spent += costUsd;
    },
    spentUsd: () => spent,
    isKnown: () => known,
  };
}
