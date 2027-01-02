import { BRAND } from '../../src/core/brand.js';
import type { Arm } from '../harness/types.js';
import {
  badge,
  box,
  escaped,
  failedMark,
  MARGIN,
  passedMark,
  rule,
  sign,
  stamp,
  STYLE,
  text,
  textEndingAt,
  WIDTH,
} from './chart-marks.js';
import { chance, countsText, daysText, dollars, dollarsBeside, earlyText, OUTCOME_WORDS } from './report.js';
import { ARMS } from './results-file.js';
import type { Spread } from './stats.js';
import {
  type ArmSummary,
  CHANCE_LIMIT,
  type Outcome,
  runsPerArm,
  type ScenarioVerdict,
  scenariosWith,
  type Verdict,
} from './verdict.js';

/** Lines of the picture, and where the next ones begin. */
interface Block {
  readonly lines: readonly string[];
  readonly next: number;
}

const { left: LEFT, right: RIGHT } = MARGIN;
/** Where an arm's runs stand: those of a success, those with a cost, and those without one since they failed. */
const RUNS = { from: 188, to: 428 };
const COSTS = { from: 188, to: 352 };
const FAILED = { from: 364, to: 402 };
const LINE = 22;
const ROW = 46;
const MOST_LETTERS = 54;
/** Where each outcome's count stands at the top; the words below it need unequal room. */
const TALLY: readonly (readonly [Outcome, number])[] = [
  ['better', LEFT],
  ['worse', LEFT + 100],
  ['no difference', LEFT + 200],
  ['no verdict', LEFT + 390],
];

function folded(content: string): string[] {
  const lines = [''];
  // A number stays beside the word in front of it, since alone on a line it says nothing.
  for (const word of content.split(/ (?!\d)/)) {
    const line = `${lines.at(-1) ?? ''} ${word}`.trimStart();
    if (line.length > MOST_LETTERS && lines.at(-1) !== '') lines.push(word);
    else lines[lines.length - 1] = line;
  }
  return lines;
}

function paragraph(top: number, sentences: readonly string[]): Block {
  const all = sentences.filter((sentence) => sentence !== '').flatMap(folded);
  const lines = all.map((line, index) => text(LEFT, top + index * LINE, 'small', line));
  return { lines, next: top + all.length * LINE };
}

// The runs stand in order, those that passed first, so that the longer row is the better one.
function successRow(y: number, arm: Arm, { runs, successes }: ArmSummary): string[] {
  const step = Math.min(20, (RUNS.to - RUNS.from) / runs);
  const size = step * 0.8;
  const marks = Array.from({ length: runs }, (_, index) => {
    const x = RUNS.from + index * step;
    return index < successes ? passedMark(arm, x, y, size) : failedMark(x, y, size);
  });
  return [...marks, textEndingAt(RIGHT, y + 14, 'value', `${String(successes)} of ${String(runs)}`)];
}

interface CostRow {
  readonly y: number;
  readonly arm: Arm;
  /** The cost at the right end of the scale. */
  readonly most: number;
  /** How both arms write their median. */
  readonly format: (cost: number) => string;
}

function costRow(
  { y, arm, most, format }: CostRow,
  { values, spread, runs, successes }: ArmSummary,
): string[] {
  const size = 10;
  const placeOf = (cost: number): number =>
    cost === Infinity
      ? (FAILED.from + FAILED.to) / 2
      : COSTS.from + Math.min(1, cost / most) * (COSTS.to - COSTS.from);
  const costs = values.filter(Number.isFinite).sort((a, b) => a - b);
  const failures = values.length - costs.length;
  const step = (FAILED.to - FAILED.from - size) / Math.max(1, failures - 1);
  const [from, to] = [placeOf(spread.q1), placeOf(spread.q3)];
  const width = Math.max(2, to - from);
  return [
    ...costs.map((cost) => passedMark(arm, placeOf(cost) - size / 2, y, size)),
    ...Array.from({ length: failures }, (_, index) => failedMark(FAILED.from + index * step, y, size)),
    // Around its middle, so that a half of one single amount is seen too.
    box((from + to - width) / 2, y + 15, width, 5),
    box(placeOf(spread.median) - 1.5, y - 4, 3, 28),
    textEndingAt(RIGHT, y + 9, 'value', format(spread.median)),
    textEndingAt(RIGHT, y + 29, 'small', `${String(successes)} of ${String(runs)} passed`),
  ];
}

const finite = (values: readonly number[]): number[] => values.filter(Number.isFinite);

const costsOf = ({ arms }: ScenarioVerdict): number[] =>
  finite([...arms.with.values, ...arms.without.values]);

// One dear run would squeeze the two middle halves into one spot, so the scale ends soon after them.
function endOfScale(verdict: ScenarioVerdict): number {
  const { arms } = verdict;
  const spreads = [arms.with.spread, arms.without.spread];
  const middle = finite(spreads.flatMap(({ q1, median, q3 }) => [q1, median, q3]));
  const dearest = Math.max(...costsOf(verdict), 0);
  return Math.min(dearest, Math.max(...middle, 0) * 1.5 || dearest) || 1;
}

function beyondScale(verdict: ScenarioVerdict): string {
  const dearer = costsOf(verdict).filter((cost) => cost > endOfScale(verdict));
  if (dearer.length === 0) return '';
  return `Dearer than the scale shows: ${String(dearer.length)}, at most ${dollars(Math.max(...dearer))}.`;
}

function armRow(y: number, verdict: ScenarioVerdict, arm: Arm): string[] {
  const { arms, measure } = verdict;
  const summary = arms[arm];
  const format = dollarsBeside([arms.with.spread.median, arms.without.spread.median]);
  const row =
    measure.kind === 'cost'
      ? costRow({ y, arm, most: endOfScale(verdict), format }, summary)
      : successRow(y, arm, summary);
  return [text(LEFT, y + 14, 'small', `${arm} ${BRAND.displayName}`), ...row];
}

function costScale(y: number, verdict: ScenarioVerdict): string[] {
  const failed = text(FAILED.from, y, 'small', 'failed');
  if (costsOf(verdict).length === 0) return [failed];
  return [
    text(COSTS.from, y, 'small', 'US$0'),
    textEndingAt(COSTS.to, y, 'small', dollars(endOfScale(verdict))),
    failed,
  ];
}

// Two amounts can differ by less than a picture shows, so the sentence names them.
function costCertainty(verdict: ScenarioVerdict): string {
  if (costsOf(verdict).length === 0) {
    return 'No run passed, with it or without it, so there is no cost to compare.';
  }
  const { arms, outcome } = verdict;
  const [withKit, without] = [arms.with.spread, arms.without.spread];
  const format = dollarsBeside([withKit.q3, without.q1], [without.q3, withKit.q1]);
  const half = ({ q1, q3 }: Spread): string => `${format(q1)} to ${format(q3)}`;
  const so = outcome === 'no difference' ? 'they touch or overlap' : 'they do not touch, so it counts';
  return `The middle half of the runs: ${half(withKit)} with, ${half(without)} without; ${so}.`;
}

function timesIn(p: number): string {
  if (p < 0.0001) return 'less than 1 time in 10,000';
  return `about 1 time in ${Number((1 / p).toPrecision(2)).toLocaleString('en-US')}`;
}

/** How sure an outcome is, in words: what luck alone would do, or whether the two ranges touch. */
function certainty(verdict: ScenarioVerdict): string {
  const { measure, outcome, p } = verdict;
  if (outcome === 'no verdict') return 'Too many runs did not count, so this decides nothing.';
  if (measure.kind === 'cost') return costCertainty(verdict);
  if (outcome === 'no difference') return `Too close to tell from luck (${chance(p)}).`;
  return `Luck alone would give a gap like this ${timesIn(p)} (${chance(p)}).`;
}

function notCounted({ arms }: ScenarioVerdict): string {
  const [withKit, without] = [arms.with.leftOut.length, arms.without.leftOut.length];
  if (withKit + without === 0) return '';
  return `Runs that do not count: ${String(withKit)} with, ${String(without)} without.`;
}

function panel(top: number, verdict: ScenarioVerdict, madeUp: boolean): Block {
  const { scenario, measure, outcome } = verdict;
  const isCost = measure.kind === 'cost';
  const rows = top + 120;
  const end = rows + ARMS.length * ROW;
  const sentences = [certainty(verdict), isCost ? beyondScale(verdict) : '', notCounted(verdict)];
  const words = paragraph(end + (isCost ? 42 : 8), sentences);
  const caption = isCost ? 'median cost of a run, less is better' : 'runs that passed every check';
  return {
    lines: [
      rule(top),
      text(LEFT, top + 34, 'name', measure.title),
      ...badge(outcome, top + 46, OUTCOME_WORDS[outcome]),
      text(LEFT, top + 100, 'small', `${scenario}: ${caption}`),
      ...ARMS.flatMap((arm, row) => armRow(rows + row * ROW, verdict, arm)),
      ...(isCost ? costScale(end + 12, verdict) : []),
      ...words.lines,
      // Beside each outcome and across its runs, so that a cropped picture still says it.
      ...(madeUp ? [textEndingAt(RIGHT, top + 67, 'small', 'MADE-UP DATA'), stamp(rows + ROW)] : []),
    ],
    next: words.next,
  };
}

function header(verdict: Verdict): Block {
  const counts = TALLY.flatMap(([outcome, x]) => [
    sign(outcome, x, 87),
    text(x + 22, 104, 'count', String(scenariosWith(verdict, outcome).length)),
    text(x, 128, 'small', OUTCOME_WORDS[outcome]),
  ]);
  const words = paragraph(160, [`${countsText(verdict)}.`]);
  return {
    lines: [
      text(LEFT, 38, 'title', `Claude Code with and without ${BRAND.displayName}`),
      text(LEFT, 64, 'small', `${verdict.madeUp ? 'MADE-UP DATA. ' : ''}${runsText(verdict)}. With it:`),
      ...counts,
      ...words.lines,
    ],
    next: words.next,
  };
}

function legend(y: number): string[] {
  return [
    passedMark('with', LEFT, y - 12, 13),
    passedMark('without', LEFT + 17, y - 12, 13),
    text(LEFT + 38, y, 'small', 'a run that passed'),
    failedMark(LEFT + 216, y - 12, 13),
    text(LEFT + 237, y, 'small', 'a run that failed'),
    box(LEFT, y + 14, 30, 5),
    text(LEFT + 38, y + LINE, 'small', 'the middle half'),
    box(LEFT + 221, y + 8, 3, 16),
    text(LEFT + 237, y + LINE, 'small', 'the median'),
  ];
}

function footer(top: number, verdict: Verdict): Block {
  const { model, claudeVersion, commit, kit } = verdict;
  // The checksum is too long for the picture; the report has it.
  const version = kit.replace(/ \(.*/, '');
  const words = paragraph(top + 30 + 2 * LINE, [
    `A gap counts when luck alone would give it less than 1 time in ${String(Math.round(1 / CHANCE_LIMIT))} (Fisher's exact test), or when the middle halves of a cost do not touch.`,
    'We wrote these tasks ourselves. Other work may differ.',
    earlyText(verdict),
    `${BRAND.displayName} ${version}, ${model}, Claude Code ${claudeVersion}.`,
    `${daysText(verdict)}, commit ${commit.slice(0, 8)}.`,
  ]);
  return { lines: [rule(top), ...legend(top + 28), ...words.lines], next: words.next };
}

const runsText = (verdict: Verdict): string =>
  `${String(verdict.scenarios.length)} tasks, ${runsPerArm(verdict)} runs each way`;

/** Draws the verdict as an SVG. The same results file always gives the same bytes. */
export function chartSvg(verdict: Verdict): string {
  const { scenarios, madeUp } = verdict;
  const blocks = [header(verdict)];
  const nextTop = (): number => blocks.at(-1)?.next ?? 0;
  for (const each of scenarios) blocks.push(panel(nextTop(), each, madeUp));
  blocks.push(footer(nextTop(), verdict));
  const height = String(nextTop());
  const outcomes = scenarios.map(({ measure, outcome }) => `${measure.title}: ${OUTCOME_WORDS[outcome]}`);
  const title = `${madeUp ? 'Made-up data. ' : ''}Claude Code with ${BRAND.displayName}, against without: ${countsText(verdict)}`;
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${String(WIDTH)}" height="${height}" viewBox="0 0 ${String(WIDTH)} ${height}" role="img" aria-labelledby="t d">`,
    `<title id="t">${escaped(title)}</title>`,
    `<desc id="d">${escaped(`${runsText(verdict)}. ${outcomes.join('; ')}.`)}</desc>`,
    `<style>\n${STYLE}\n</style>`,
    `<rect x="0.5" y="0.5" width="${String(WIDTH - 1)}" height="${String(nextTop() - 1)}" rx="8" class="card"/>`,
    ...blocks.flatMap((block) => block.lines),
    '</svg>',
  ];
  return `${lines.join('\n')}\n`;
}
