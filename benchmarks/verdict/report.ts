import type { Measure } from './measures.js';
import { ARMS } from './results-file.js';
import type { Spread } from './stats.js';
import {
  type ArmSummary,
  FEWEST_BETTER,
  type Outcome,
  runsPerArm,
  type ScenarioVerdict,
  scenariosWith,
  type Verdict,
} from './verdict.js';

/** The first line of everything said about made-up data. */
export const MADE_UP_LINE =
  'MADE-UP DATA: these sessions were written by hand or played back. Nothing below says anything about the kit.';

/** How each outcome reads, in the report and in the chart. */
export const OUTCOME_TEXT: Readonly<Record<Outcome, string>> = {
  better: 'BETTER WITH THE KIT',
  worse: 'WORSE WITH THE KIT',
  'no difference': 'NO DIFFERENCE',
};

// Four decimals, so that two costs which differ do not read as equal.
const dollars = (value: number): string => (value === Infinity ? 'failed' : `US$${value.toFixed(4)}`);
const whole = (value: number): string => Math.round(value).toLocaleString('en-US');

function spreadText({ q1, median, q3 }: Spread, format: (value: number) => string): string {
  return `median ${format(median)}, IQR ${format(q1)} to ${format(q3)}`;
}

/** An arm's median and IQR of the measure that decides its scenario. */
export const measureText = ({ kind }: Measure, spread: Spread): string =>
  spreadText(spread, kind === 'cost' ? dollars : String);

const MEASURE_NAME: Readonly<Record<Measure['kind'], string>> = {
  success: 'success, where 1 is a run that passed all its checks and 0 one that did not',
  cost: 'cost of a successful run; a failed run ranks as dearer than any other',
};

function armLines(arm: string, measure: Measure, summary: ArmSummary): string[] {
  const { runs, leftOut, successes, spread, tokens, costUsd } = summary;
  return [
    `  ${arm} the kit: ${String(runs)} runs count, ${String(leftOut.length)} do not; ${String(successes)} succeeded`,
    `    the measure: ${measureText(measure, spread)}`,
    `    all runs that count: tokens ${spreadText(tokens, whole)}; cost ${spreadText(costUsd, dollars)}`,
    ...leftOut.map(({ run, reason }) => `    run ${String(run)} does not count: ${reason}`),
  ];
}

function scenarioLines({ scenario, measure, arms, outcome, p }: ScenarioVerdict): string[] {
  return [
    '',
    `${scenario}: ${OUTCOME_TEXT[outcome]}`,
    `  Measure: ${MEASURE_NAME[measure.kind]}.`,
    `  Why this one: ${measure.reason}`,
    ...ARMS.flatMap((arm) => armLines(arm, measure, arms[arm])),
    `  For information only: Fisher's exact test on the successes gives p = ${p.toFixed(4)}.`,
  ];
}

/** The day or days the runs took place. */
export const daysText = ({ firstDay, lastDay }: Verdict): string =>
  firstDay === lastDay ? firstDay : `${firstDay} to ${lastDay}`;

/** Says in one sentence whether the gate is met; made-up data never meets it. */
export function gateText(verdict: Verdict): string {
  if (verdict.madeUp) {
    return `Gate: NO RESULT, the data is made up. Real runs with these numbers would ${verdict.met ? '' : 'not '}meet it.`;
  }
  return `Gate: ${verdict.met ? 'MET' : 'NOT MET'}.`;
}

function tally(verdict: Verdict): string {
  const better = scenariosWith(verdict, 'better');
  const worse = scenariosWith(verdict, 'worse');
  const named = (ids: readonly string[]): string => (ids.length === 0 ? 'none' : ids.join(', '));
  return `Better: ${named(better)}. Worse: ${named(worse)}. It takes ${String(FEWEST_BETTER)} better out of ${String(verdict.scenarios.length)}.`;
}

/** The whole verdict as text. */
export function reportText(verdict: Verdict): string {
  const { model, claudeVersion, commit } = verdict;
  return [
    ...(verdict.madeUp ? [MADE_UP_LINE] : []),
    `${runsPerArm(verdict)} runs per scenario and arm count. Model ${model}, Claude Code ${claudeVersion}, commit ${commit}, ${daysText(verdict)}.`,
    ...verdict.scenarios.flatMap(scenarioLines),
    '',
    gateText(verdict),
    tally(verdict),
    '',
  ].join('\n');
}
