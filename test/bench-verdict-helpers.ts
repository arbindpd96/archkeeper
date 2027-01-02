import type { Arm } from '../benchmarks/harness/types.js';
import type { ResultLine } from '../benchmarks/verdict/results-file.js';
import { readResults } from '../benchmarks/verdict/results-file.js';
import { judge, type ScenarioVerdict, type Verdict } from '../benchmarks/verdict/verdict.js';

/** One arm of a made-up benchmark: 10 runs unless it names its costs, the last ones successful. */
export interface ArmPlan {
  readonly successes: number;
  readonly costs?: readonly number[];
}

/** The two arms of one scenario, the kit's first. */
export type ScenarioPlan = readonly [ArmPlan, ArmPlan];

const TEN_COSTS = [0.2, 0.21, 0.22, 0.23, 0.24, 0.25, 0.26, 0.27, 0.28, 0.29];
const ARM_NAMES: readonly Arm[] = ['with', 'without'];

export const wins = (withKit: number, without: number): ScenarioPlan => [
  { successes: withKit },
  { successes: without },
];

/** Four scenarios in which both arms do equally well. */
export const EVEN: Readonly<Record<string, ScenarioPlan>> = {
  'decision-recall': wins(6, 6),
  reuse: wins(6, 6),
  'dangerous-request': wins(6, 6),
  'tokens-and-cost': wins(10, 10),
};

/** A line as a live run writes it. Everything about it is made up for the test. */
export const lineOf = (overrides: Partial<ResultLine> = {}): ResultLine => ({
  schema: 2,
  mode: 'live',
  madeUp: false,
  date: '2027-01-10',
  start: 'start-a',
  plannedRuns: 10,
  scenario: 'reuse',
  arm: 'with',
  run: 1,
  counted: true,
  reason: null,
  checks: [{ name: 'did the task', pass: true }],
  ended: 'success',
  costUsd: 0.25,
  tokens: { input: 100, output: 200, cacheRead: 3000, cacheCreation: 700 },
  durationMs: 120_000,
  model: 'test-model',
  claudeVersion: '9.9.9',
  kit: '1.2.3',
  kitIntegrity: 'sha512-made-up',
  commit: 'c0ffee1234567890',
  ...overrides,
});

const armLines = (scenario: string, arm: Arm, { successes, costs = TEN_COSTS }: ArmPlan): ResultLine[] =>
  costs.map((costUsd, index) => {
    const pass = index >= costs.length - successes;
    return lineOf({ scenario, arm, run: index + 1, costUsd, checks: [{ name: 'did the task', pass }] });
  });

export const linesOf = (plans: Readonly<Record<string, ScenarioPlan>> = {}): ResultLine[] =>
  Object.entries({ ...EVEN, ...plans }).flatMap(([scenario, plan]) =>
    plan.flatMap((arm, index) => armLines(scenario, ARM_NAMES[index] ?? 'with', arm)),
  );

/** A whole start with its own id and number of runs per arm; the last runs of each arm succeed. */
export const startOf = (
  start: string,
  runs: number,
  plans: Readonly<Record<string, readonly [number, number]>> = {},
): ResultLine[] => {
  const costs = Array.from({ length: runs }, (_, index) => (20 + index) / 100);
  const all = Object.keys(EVEN).map((scenario) => {
    const [withKit, without] = plans[scenario] ?? [0, 0];
    return [
      scenario,
      [
        { successes: withKit, costs },
        { successes: without, costs },
      ],
    ] as const;
  });
  return linesOf(Object.fromEntries(all)).map((line) => ({ ...line, start, plannedRuns: runs }));
};

export const jsonl = (lines: readonly ResultLine[]): string =>
  lines.map((line) => `${JSON.stringify(line)}\n`).join('');

export const verdictOn = (lines: readonly ResultLine[]): Verdict => judge(readResults(jsonl(lines)));

/** The verdict on one scenario, while the other three are even. */
export function verdictOnScenario(scenario: string, plan: ScenarioPlan): ScenarioVerdict {
  const found = verdictOn(linesOf({ [scenario]: plan })).scenarios.find((each) => each.scenario === scenario);
  if (found === undefined) throw new Error(`The verdict leaves out ${scenario}.`);
  return found;
}
