import { ACCOUNT_LIMIT } from '../harness/account-limit.js';
import type { Arm } from '../harness/types.js';
import { type Measure, MEASURES, succeeded } from './measures.js';
import { kitOf, leftOutBecause, type ResultLine, type Results } from './results-file.js';
import { type Start, startsOf } from './starts.js';
import { fisherP, type Spread, spreadOf } from './stats.js';

/** The fewest scenarios that must be better for the public launch (gate G4, ADR-0018). */
export const FEWEST_BETTER = 2;

/** The most runs of one arm that may not count: with more, what is left could flatter that arm. */
export const MOST_LEFT_OUT = 2;

/** Successes differ only when Fisher's exact test puts chance below this (ADR-0018's note). */
export const CHANCE_LIMIT = 0.05;

/** How the arm with the kit did against the one without it, or that nobody can say. */
export type Outcome = 'better' | 'worse' | 'no difference' | 'no verdict';

/** A run that does not count, and why. */
export interface LeftOut {
  readonly start: string;
  readonly run: number;
  readonly reason: string;
  /** Whether the account's limit is why, which counts against neither arm. */
  readonly atLimit: boolean;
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
  /** Undefined when Claude Code named no time for one of the runs, so that no sum passes for the whole. */
  readonly durationMs: Spread | undefined;
}

/** One scenario's measure, both arms and who did better. `p` is Fisher's on the successes; it decides nothing on cost. */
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
  /** The published kit under test with its checksum, or `not published`, which only made-up data can say. */
  readonly kit: string;
  readonly commit: string;
  readonly firstDay: string;
  readonly lastDay: string;
  readonly starts: readonly Start[];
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

// A stream without a time reads as 0, and no session takes that long.
function timesOf(lines: readonly ResultLine[]): Spread | undefined {
  const times = lines.map(({ durationMs }) => durationMs ?? 0);
  return times.includes(0) ? undefined : spreadOf(times);
}

function summaryOf(lines: readonly ResultLine[], measure: Measure): ArmSummary {
  const counting = lines.filter((line) => leftOutBecause(line) === undefined);
  const values = counting.map(measure.valueOf);
  return {
    runs: counting.length,
    leftOut: lines.flatMap((line) => {
      const reason = leftOutBecause(line);
      const atLimit = line.ended === ACCOUNT_LIMIT;
      return reason === undefined ? [] : [{ start: line.start, run: line.run, reason, atLimit }];
    }),
    successes: counting.filter(succeeded).length,
    values,
    spread: spreadOf(values),
    tokens: spreadOf(counting.map(totalTokens)),
    costUsd: spreadOf(counting.map(({ costUsd }) => costUsd ?? 0)),
    durationMs: timesOf(counting),
  };
}

/** How many runs of an arm do not count for a reason that is held against it. */
export const faultsOf = ({ leftOut }: ArmSummary): number => leftOut.filter(({ atLimit }) => !atLimit).length;

type Arms = ScenarioVerdict['arms'];

const successRate = ({ successes, runs }: ArmSummary): number => successes / runs;

function outcomeBySuccess({ with: withKit, without }: Arms, p: number): Outcome {
  if (p >= CHANCE_LIMIT) return 'no difference';
  return successRate(withKit) > successRate(without) ? 'better' : 'worse';
}

// Ranges that touch overlap: only a gap between them counts.
function outcomeByCost({ with: withKit, without }: Arms): Outcome {
  if (withKit.spread.q3 < without.spread.q1) return 'better';
  return withKit.spread.q1 > without.spread.q3 ? 'worse' : 'no difference';
}

function outcomeOf({ kind }: Measure, arms: Arms, p: number): Outcome {
  if (Math.max(faultsOf(arms.with), faultsOf(arms.without)) > MOST_LEFT_OUT) return 'no verdict';
  return kind === 'success' ? outcomeBySuccess(arms, p) : outcomeByCost(arms);
}

function judgeScenario(scenario: string, measure: Measure, lines: readonly ResultLine[]): ScenarioVerdict {
  const own = lines.filter((line) => line.scenario === scenario);
  const armOf = (arm: Arm): ArmSummary =>
    summaryOf(
      own.filter((line) => line.arm === arm),
      measure,
    );
  const arms = { with: armOf('with'), without: armOf('without') };
  const p = fisherP(arms.with, arms.without);
  return { scenario, measure, arms, outcome: outcomeOf(measure, arms, p), p };
}

function testedIn(lines: readonly ResultLine[]): Pick<Verdict, 'model' | 'claudeVersion' | 'kit' | 'commit'> {
  const known = lines.find((line) => leftOutBecause(line) === undefined);
  return {
    model: known?.model ?? 'unknown',
    claudeVersion: known?.claudeVersion ?? 'unknown',
    kit: lines.map(kitOf).find((kit) => kit !== undefined) ?? 'not published',
    commit: known?.commit ?? 'unknown',
  };
}

/** Judges a results file that has no problems, by the method in `benchmarks/scenarios/README.md`. */
export function judge({ lines, madeUp, problems }: Results): Verdict {
  if (problems.length > 0) throw new Error(`There is no verdict on this file: ${problems.join('; ')}.`);
  const scenarios = Object.entries(MEASURES).map(([scenario, measure]) =>
    judgeScenario(scenario, measure, lines),
  );
  const days = lines.map(({ date }) => date).sort();
  return {
    madeUp,
    ...testedIn(lines),
    firstDay: days[0] ?? 'unknown',
    lastDay: days.at(-1) ?? 'unknown',
    starts: startsOf(lines),
    scenarios,
    met: scenarios.filter(({ outcome }) => outcome === 'better').length >= FEWEST_BETTER,
  };
}
