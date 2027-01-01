/** The median and the two quartiles of some runs. */
export interface Spread {
  readonly q1: number;
  readonly median: number;
  readonly q3: number;
}

// Subtracting would give NaN for two runs that both rank as infinitely dear.
function ascending(a: number, b: number): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function middleOf(sorted: readonly number[]): number {
  const half = sorted.length / 2;
  const middle = sorted.slice(Math.ceil(half) - 1, Math.floor(half) + 1);
  return middle.reduce((sum, value) => sum + value, 0) / middle.length;
}

/**
 * Returns the median and the quartiles as taught in school: the medians of the lower and the upper half.
 * When the number of runs is odd, the middle run is in neither half. With 10 runs the quartiles are the third
 * lowest and the third highest, so each is a run that happened.
 */
export function spreadOf(values: readonly number[]): Spread {
  if (values.length < 2) throw new Error('A spread needs at least 2 values.');
  const sorted = [...values].sort(ascending);
  const half = Math.floor(sorted.length / 2);
  return {
    q1: middleOf(sorted.slice(0, half)),
    median: middleOf(sorted),
    q3: middleOf(sorted.slice(-half)),
  };
}

function choose(n: number, k: number): number {
  let ways = 1;
  for (let step = 1; step <= k; step += 1) ways = (ways * (n - k + step)) / step;
  return ways;
}

/** How many runs of an arm succeeded, of how many. */
export interface Successes {
  readonly successes: number;
  readonly runs: number;
}

// Equal probabilities can differ in their last digits after rounding.
const ROUNDING = 1 + 1e-9;

/** Fisher's exact test, two-sided: how often chance alone gives a table as unlikely as this one, or less likely. */
export function fisherP(one: Successes, other: Successes): number {
  const hits = one.successes + other.successes;
  const tables = choose(one.runs + other.runs, hits);
  const chance = (successes: number): number =>
    (choose(one.runs, successes) * choose(other.runs, hits - successes)) / tables;
  const fewest = Math.max(0, hits - other.runs);
  const most = Math.min(one.runs, hits);
  const chances = Array.from({ length: most - fewest + 1 }, (_, index) => chance(fewest + index));
  const seen = chance(one.successes) * ROUNDING;
  return Math.min(
    1,
    chances.filter((each) => each <= seen).reduce((sum, each) => sum + each, 0),
  );
}
