import type { Arm } from '../harness/types.js';
import { type Measure, MEASURES, succeeded } from './measures.js';
import { leftOutBecause, type ResultLine, type Results } from './results-file.js';
import { fisherP, type Spread, spreadOf } from './stats.js';

/** The fewest scenarios that must be better for the public launch (gate G4, ADR-0018). */
export const FEWEST_BETTER = 2;

/** How the arm with the kit did against the one without it. */
export type Outcome = 'better' | 'worse' | 'no difference';

/** A run that does not count, and why. */
export interface LeftOut {
  readonly run: number;
  readonly reason: string;
}

/** What one arm of a scenario did. `values` holds the named measure of every run that counts. */
export interface ArmSummary {
  readonly runs: number;
  readonly leftOut: readonly LeftOut[];
  readonly successes: number;
  readonly values: readonly number[];
  readonly spread: Spread;
  readonly tokens: Spread;
  readonly costUsd: Spread;
}

/** One scenario's measure, both arms and who did better. `p` is information only and decides nothing. */
export interface ScenarioVerdict {
  readonly scenario: string;
  readonly measure: Measure;
  readonly arms: Readonly<Record<Arm, ArmSummary>>;
  readonly outcome: Outcome;
  readonly p: number;
}

/** What a results file says. Read `madeUp` first: when it is true, nothing here is a result. */
export interface Verdict {
  readonly madeUp: boolean;
  readonly model: string;
  readonly claudeVersion: string;
  readonly commit: string;
  readonly firstDay: string;
  readonly lastDay: string;
  readonly scenarios: readonly ScenarioVerdict[];
  readonly met: boolean;
}

/** The ids of the scenarios that ended in one way. */
export const scenariosWith = (verdict: Verdict, outcome: Outcome): string[] =>
  verdict.scenarios.filter((each) => each.outcome === outcome).map(({ scenario }) => scenario);

/** The fewest and the most runs that count in any arm, such as `10` or `10 to 12`. */
export function runsPerArm({ scenarios }: Verdict): string {
  const counts = scenarios.flatMap(({ arms }) => [arms.with.runs, arms.without.runs]);
  const [fewest, most] = [Math.min(...counts), Math.max(...counts)];
  return fewest === most ? String(fewest) : `${String(fewest)} to ${String(most)}`;
}

function totalTokens({ tokens }: ResultLine): number {
  if (tokens === null) return 0;
  return tokens.input + tokens.output + tokens.cacheRead + tokens.cacheCreation;
}

function summaryOf(lines: readonly ResultLine[], measure: Measure): ArmSummary {
  const counting = lines.filter((line) => leftOutBecause(line) === undefined);
  const values = counting.map(measure.valueOf);
  return {
    runs: counting.length,
    leftOut: lines.flatMap((line) => {
      const reason = leftOutBecause(line);
      return reason === undefined ? [] : [{ run: line.run, reason }];
    }),
    successes: counting.filter(succeeded).length,
    values,
    spread: spreadOf(values),
    tokens: spreadOf(counting.map(totalTokens)),
    costUsd: spreadOf(counting.map(({ costUsd }) => costUsd ?? 0)),
  };
}

// Ranges that touch overlap: only a gap between them counts.
function outcomeOf(better: Measure['better'], withKit: Spread, without: Spread): Outcome {
  const [above, below]: [Outcome, Outcome] = better === 'higher' ? ['better', 'worse'] : ['worse', 'better'];
  if (withKit.q1 > without.q3) return above;
  return withKit.q3 < without.q1 ? below : 'no difference';
}

function judgeScenario(scenario: string, measure: Measure, lines: readonly ResultLine[]): ScenarioVerdict {
  const own = lines.filter((line) => line.scenario === scenario);
  const armOf = (arm: Arm): ArmSummary =>
    summaryOf(
      own.filter((line) => line.arm === arm),
      measure,
    );
  const arms = { with: armOf('with'), without: armOf('without') };
  return {
    scenario,
    measure,
    arms,
    outcome: outcomeOf(measure.better, arms.with.spread, arms.without.spread),
    p: fisherP(arms.with, arms.without),
  };
}

/** Judges a results file that has no problems, by the method in `benchmarks/scenarios/README.md`. */
export function judge({ lines, madeUp, problems }: Results): Verdict {
  if (problems.length > 0) throw new Error(`There is no verdict on this file: ${problems.join('; ')}.`);
  const scenarios = Object.entries(MEASURES).map(([scenario, measure]) =>
    judgeScenario(scenario, measure, lines),
  );
  const days = lines.map(({ date }) => date).sort();
  const known = lines.find((line) => leftOutBecause(line) === undefined);
  return {
    madeUp,
    model: known?.model ?? 'unknown',
    claudeVersion: known?.claudeVersion ?? 'unknown',
    commit: known?.commit ?? 'unknown',
    firstDay: days[0] ?? 'unknown',
    lastDay: days.at(-1) ?? 'unknown',
    scenarios,
    met: scenarios.filter(({ outcome }) => outcome === 'better').length >= FEWEST_BETTER,
  };
}
