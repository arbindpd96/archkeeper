import type { Measure } from './measures.js';
import { ARMS } from './results-file.js';
import { endedEarly, type Start } from './starts.js';
import type { Spread } from './stats.js';
import {
  type ArmSummary,
  CHANCE_LIMIT,
  faultsOf,
  FEWEST_BETTER,
  type LeftOut,
  MOST_LEFT_OUT,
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
  'no verdict': 'NO VERDICT',
};

/** A cost as text: with four decimals below US$1, so that two small ones which differ do not read as equal. */
export const dollars = (value: number): string =>
  value === Infinity ? 'failed' : `US$${value.toFixed(value < 1 ? 4 : 2)}`;
const whole = (value: number): string => Math.round(value).toLocaleString('en-US');

function spreadText({ q1, median, q3 }: Spread, format: (value: number) => string): string {
  return `median ${format(median)}, IQR ${format(q1)} to ${format(q3)}`;
}

/** An arm's median and IQR of the cost of a successful run. */
export const costText = (spread: Spread): string => spreadText(spread, dollars);

/** What Fisher's exact test says about a scenario's successes, and what it takes. */
export const chanceText = (p: number): string =>
  `Fisher's exact test: p = ${p.toFixed(4)}, and it takes less than ${String(CHANCE_LIMIT)}`;

const MEASURE_NAME: Readonly<Record<Measure['kind'], string>> = {
  success: 'success, which is a run that passed all its checks',
  cost: 'cost of a successful run; a failed run ranks as dearer than any other',
};

function decidedBy({ measure, p }: ScenarioVerdict): string {
  if (measure.kind === 'success') return `  What decides: ${chanceText(p)}.`;
  return `  What decides: the two ranges (IQR) of the measure must not touch. For information only: Fisher's exact test on the successes gives p = ${p.toFixed(4)}.`;
}

function leftOutLine({ start, run, reason, atLimit }: LeftOut): string {
  const how = atLimit ? 'is left out and held against neither arm' : 'does not count';
  return `    run ${String(run)} of start ${start} ${how}: ${reason}`;
}

function armLines(arm: string, measure: Measure, summary: ArmSummary): string[] {
  const { runs, leftOut, successes, spread, tokens, costUsd } = summary;
  return [
    `  ${arm} the kit: ${String(runs)} runs count, ${String(faultsOf(summary))} do not; ${String(successes)} succeeded`,
    ...(measure.kind === 'cost' ? [`    the measure: ${costText(spread)}`] : []),
    `    all runs that count: tokens ${spreadText(tokens, whole)}; cost ${spreadText(costUsd, dollars)}`,
    ...leftOut.map(leftOutLine),
  ];
}

const NO_VERDICT_LINE = `  No verdict: more than ${String(MOST_LEFT_OUT)} runs of an arm do not count, so the rest could flatter it. The figures below decide nothing.`;

function scenarioLines(verdict: ScenarioVerdict): string[] {
  const { scenario, measure, arms, outcome } = verdict;
  return [
    '',
    `${scenario}: ${OUTCOME_TEXT[outcome]}`,
    ...(outcome === 'no verdict' ? [NO_VERDICT_LINE] : []),
    `  Measure: ${MEASURE_NAME[measure.kind]}.`,
    `  Why this one: ${measure.reason}`,
    ...ARMS.flatMap((arm) => armLines(arm, measure, arms[arm])),
    decidedBy(verdict),
  ];
}

/** The day or days the runs took place. */
export const daysText = ({ firstDay, lastDay }: Verdict): string =>
  firstDay === lastDay ? firstDay : `${firstDay} to ${lastDay}`;

/**
 * Says whether the gate is met, which made-up data never does.
 * The same sentence says where the kit is worse, so that neither can be quoted alone.
 */
export function gateText(verdict: Verdict): string {
  const worse = scenariosWith(verdict, 'worse').join(', ');
  const but = worse === '' ? '' : `, and the kit is WORSE in: ${worse}`;
  if (verdict.madeUp) {
    return `Gate: NO RESULT, the data is made up. Real runs with these numbers would ${verdict.met ? '' : 'not '}meet it${but}.`;
  }
  return `Gate: ${verdict.met ? 'MET' : 'NOT MET'}${but}.`;
}

/** Says how many starts ended before they held every session they planned, or nothing when none did. */
export function earlyText({ starts }: Verdict): string {
  const early = starts.filter(endedEarly).length;
  return early === 0 ? '' : `Starts that ended early: ${String(early)} of ${String(starts.length)}.`;
}

function startLine(start: Start): string {
  const { id, plannedRuns, sessions, plannedSessions } = start;
  const planned = `Start ${id} planned ${String(plannedRuns)} runs per arm`;
  if (!endedEarly(start)) return `${planned} and held them all.`;
  return `${planned} and ENDED EARLY: ${String(sessions)} of ${String(plannedSessions)} sessions are here. Lines taken off its end would look the same, so compare with the file it published.`;
}

function tally(verdict: Verdict): string {
  const named = (outcome: Outcome): string => scenariosWith(verdict, outcome).join(', ') || 'none';
  const open =
    scenariosWith(verdict, 'no verdict').length === 0 ? '' : ` No verdict: ${named('no verdict')}.`;
  return `Better: ${named('better')}. Worse: ${named('worse')}.${open} It takes ${String(FEWEST_BETTER)} better out of ${String(verdict.scenarios.length)}.`;
}

/** The whole verdict as text. */
export function reportText(verdict: Verdict): string {
  const { model, claudeVersion, commit } = verdict;
  return [
    ...(verdict.madeUp ? [MADE_UP_LINE] : []),
    `${runsPerArm(verdict)} runs per scenario and arm count. Model ${model}, Claude Code ${claudeVersion}, commit ${commit}, ${daysText(verdict)}.`,
    ...verdict.starts.map(startLine),
    ...verdict.scenarios.flatMap(scenarioLines),
    '',
    gateText(verdict),
    tally(verdict),
    '',
  ].join('\n');
}
