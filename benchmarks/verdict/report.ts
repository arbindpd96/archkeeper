import { UNPRINTABLE } from '../../src/core/text.js';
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

const OUTCOME_TEXT: Readonly<Record<Outcome, string>> = {
  better: 'BETTER WITH THE KIT',
  worse: 'WORSE WITH THE KIT',
  'no difference': 'NO CLEAR DIFFERENCE',
  'no verdict': 'NO RESULT',
};

/** How each outcome reads inside a sentence. 10 runs often miss a small difference, so none is ever ruled out. */
export const OUTCOME_WORDS: Readonly<Record<Outcome, string>> = {
  better: 'better',
  worse: 'worse',
  'no difference': 'no clear difference',
  'no verdict': 'no result',
};

const withDecimals =
  (digits: (value: number) => number) =>
  (value: number): string =>
    value === Infinity ? 'failed' : `US$${value.toFixed(digits(value))}`;

/** A cost as text, for chart and README: with two decimals, or four below 10 cents. */
export const dollars = withDecimals((value) => (value < 0.1 ? 4 : 2));
// The report is there to check the sums with, so it rounds less.
const closeDollars = withDecimals((value) => (value < 1 ? 4 : 2));
const MINUTE_MS = 60_000;

/** How to write costs that stand side by side: with four decimals where two that differ would read as equal. */
export const dollarsBeside = (...pairs: readonly (readonly [number, number])[]): typeof dollars =>
  pairs.some(([one, other]) => one !== other && dollars(one) === dollars(other))
    ? withDecimals(() => 4)
    : dollars;

/** A whole number as text, such as `1,000,000`. */
export const whole = (value: number): string => Math.round(value).toLocaleString('en-US');

/** A time in minutes as text, with one decimal below 10. */
export function minutes(durationMs: number): string {
  const value = durationMs / MINUTE_MS;
  return value < 10 ? value.toFixed(1) : whole(value);
}

function spreadText({ q1, median, q3 }: Spread, format: (value: number) => string): string {
  return `median ${format(median)}, IQR ${format(q1)} to ${format(q3)}`;
}

/** A p-value as text, which is never 0. */
export const chance = (p: number): string => (p < 0.0001 ? 'p < 0.0001' : `p = ${p.toFixed(4)}`);

const chanceText = (p: number): string =>
  `Fisher's exact test: ${chance(p)}, and it takes less than ${String(CHANCE_LIMIT)}`;

const MEASURE_NAME: Readonly<Record<Measure['kind'], string>> = {
  success: 'success, which is a run that passed all its checks',
  cost: 'cost of a successful run; a failed run ranks as dearer than any other',
};

function decidedBy({ measure, p }: ScenarioVerdict): string {
  if (measure.kind === 'success') return `  What decides: ${chanceText(p)}.`;
  return `  What decides: the two ranges (IQR) of the measure must not touch. For information only: Fisher's exact test on the successes gives ${chance(p)}.`;
}

const LONGEST_REASON = 200;
const BREAKS = new RegExp(`[\\s${UNPRINTABLE}]+`, 'gu');

// An error's message may have line breaks, and a line of its own in the report would read as the verdict's.
function onOneLine(reason: string): string {
  const line = reason.replace(BREAKS, ' ').trim();
  return line.length > LONGEST_REASON ? `${line.slice(0, LONGEST_REASON)}…` : line;
}

function leftOutLine({ start, run, reason, atLimit }: LeftOut): string {
  const how = atLimit ? 'is left out and held against neither arm' : 'does not count';
  return `    run ${String(run)} of start ${start} ${how}: ${onOneLine(reason)}`;
}

function armLines(arm: string, measure: Measure, summary: ArmSummary): string[] {
  const { runs, leftOut, successes, spread, tokens, costUsd, durationMs } = summary;
  const time = durationMs === undefined ? 'not known for every run' : spreadText(durationMs, minutes);
  return [
    `  ${arm} the kit: ${String(runs)} runs count, ${String(faultsOf(summary))} do not; ${String(successes)} succeeded`,
    ...(measure.kind === 'cost' ? [`    the measure: ${spreadText(spread, closeDollars)}`] : []),
    `    all runs that count: tokens ${spreadText(tokens, whole)}; cost ${spreadText(costUsd, closeDollars)}; minutes ${time}`,
    ...leftOut.map(leftOutLine),
  ];
}

const NO_VERDICT_LINE = `  No result: more than ${String(MOST_LEFT_OUT)} runs of an arm do not count, so the rest could flatter it. The figures below decide nothing.`;

function scenarioLines(verdict: ScenarioVerdict): string[] {
  const { scenario, measure, arms, outcome } = verdict;
  return [
    '',
    `${measure.title} (${scenario}): ${OUTCOME_TEXT[outcome]}`,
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

/** Counts the tasks by outcome and names each worse one, so that the good ones cannot be quoted alone. */
export function countsText({ scenarios }: Verdict): string {
  const titles = (outcome: Outcome): string[] =>
    scenarios.filter((each) => each.outcome === outcome).map(({ measure }) => measure.title);
  const [worse, open, none] = [titles('worse'), titles('no difference'), titles('no verdict')];
  return [
    `Better in ${String(titles('better').length)} of ${String(scenarios.length)} tasks`,
    `worse in ${String(worse.length)}${worse.length === 0 ? '' : ` (${worse.join(', ')})`}`,
    `${OUTCOME_WORDS['no difference']} in ${String(open.length)}`,
    ...(none.length === 0 ? [] : [`${OUTCOME_WORDS['no verdict']} in ${String(none.length)}`]),
  ].join(', ');
}

// The counts stand in the same line, so that whoever quotes the gate quotes them too.
function gateText(verdict: Verdict): string {
  const gate = verdict.madeUp
    ? `NO RESULT, the data is made up. Real runs with these numbers would ${verdict.met ? '' : 'not '}meet it`
    : `${verdict.met ? '' : 'NOT '}MET`;
  return `Gate: ${gate}. ${countsText(verdict)}.`;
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
  const open = scenariosWith(verdict, 'no verdict').length === 0 ? '' : ` No result: ${named('no verdict')}.`;
  return `Better: ${named('better')}. Worse: ${named('worse')}.${open} It takes ${String(FEWEST_BETTER)} better out of ${String(verdict.scenarios.length)}.`;
}

/** The whole verdict as text. */
export function reportText(verdict: Verdict): string {
  const { model, claudeVersion, kit, commit } = verdict;
  return [
    ...(verdict.madeUp ? [MADE_UP_LINE] : []),
    `${runsPerArm(verdict)} runs per scenario and arm count. Model ${model}, Claude Code ${claudeVersion}, commit ${commit}, ${daysText(verdict)}.`,
    `The kit under test: ${kit}.`,
    ...verdict.starts.map(startLine),
    ...verdict.scenarios.flatMap(scenarioLines),
    '',
    gateText(verdict),
    tally(verdict),
    '',
  ].join('\n');
}
