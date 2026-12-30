import type { Measure } from './measures.js';
import { daysText, dollars, earlyText, gateText, measureText, OUTCOME_TEXT } from './report.js';
import { ARMS } from './results-file.js';
import {
  type ArmSummary,
  type Outcome,
  runsPerArm,
  type ScenarioVerdict,
  scenariosWith,
  type Verdict,
} from './verdict.js';

const WIDTH = 900;
const HEADER = 104;
const PANEL = 142;
const FOOTER = 48;
const LEFT = 28;
const PLOT = { from: 160, to: 496 };
const FAILED_LANE = { from: 512, to: 556 };
const TEXT_AT = 580;
const MARK = 14;

// An image cannot see GitHub's theme, only the system's, so it brings its own background in both.
const STYLE = [
  'text{font-family:-apple-system,"Segoe UI",Helvetica,Arial,sans-serif;font-size:13px;fill:#1f2328}',
  '.card{fill:#ffffff;stroke:#d1d9e0}',
  '.title{font-size:20px;font-weight:600}',
  '.name{font-size:15px;font-weight:600}',
  '.small{font-size:12px;fill:#59636e}',
  // The edge in the card's colour keeps marks apart that lie close together.
  '.done{fill:#0969da;stroke:#ffffff}',
  '.failed{fill:none;stroke:#1f2328;stroke-width:1.5}',
  '.range{fill:#1f2328}',
  '.rule{stroke:#d1d9e0}',
  '.stamp{font-size:58px;font-weight:700;fill:#1f2328;fill-opacity:0.28}',
  '@media (prefers-color-scheme:dark){',
  'text{fill:#f0f6fc}',
  '.card{fill:#0d1117;stroke:#3d444d}',
  '.small{fill:#9198a1}',
  '.done{fill:#4493f8;stroke:#0d1117}',
  '.failed{stroke:#f0f6fc}',
  '.range{fill:#f0f6fc}',
  '.rule{stroke:#3d444d}',
  '.stamp{fill:#f0f6fc}',
  '}',
].join('\n');

const ESCAPES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escaped = (text: string): string => text.replace(/[&<>"]/g, (character) => ESCAPES[character] ?? '');
const at = (value: number): string => String(Math.round(value * 100) / 100);

const text = (x: number, y: number, content: string, kind = ''): string =>
  `<text x="${at(x)}" y="${at(y)}"${kind === '' ? '' : ` class="${kind}"`}>${escaped(content)}</text>`;

const textEndingAt = (x: number, y: number, content: string): string =>
  `<text x="${at(x)}" y="${at(y)}" text-anchor="end" class="name">${escaped(content)}</text>`;

const box = (x: number, y: number, width: number, height: number): string =>
  `<rect x="${at(x)}" y="${at(y)}" width="${at(width)}" height="${at(height)}" class="range"/>`;

const doneMark = (x: number, y: number, size: number): string =>
  `<rect x="${at(x)}" y="${at(y)}" width="${at(size)}" height="${at(size)}" class="done"/>`;

const failedMark = (x: number, y: number, size: number): string =>
  `<path d="M${at(x)} ${at(y)}h${at(size)}v${at(size)}h${at(-size)}zl${at(size)} ${at(size)}m${at(-size)} 0l${at(size)} ${at(-size)}" class="failed"/>`;

// The runs stand in order, failed ones first, so the bar below covers the same runs the quartiles are taken from.
function successRow(y: number, { runs, successes }: ArmSummary): string[] {
  const step = Math.min(MARK + 6, (PLOT.to - PLOT.from) / runs);
  const size = Math.min(MARK, step * 0.8);
  const marks = Array.from({ length: runs }, (_, index) =>
    (index < runs - successes ? failedMark : doneMark)(PLOT.from + index * step, y, size),
  );
  const firstQuartileRun = (Math.floor(runs / 2) - 1) / 2;
  const start = PLOT.from + firstQuartileRun * step;
  const end = PLOT.from + (runs - 1 - firstQuartileRun) * step + size;
  return [...marks, box(start, y + size + 4, end - start, 4)];
}

function costRow(y: number, { values, spread }: ArmSummary, dearest: number): string[] {
  const size = 9;
  const placeOf = (cost: number): number =>
    cost === Infinity
      ? (FAILED_LANE.from + FAILED_LANE.to) / 2
      : PLOT.from + (cost / dearest) * (PLOT.to - PLOT.from);
  const costs = values.filter(Number.isFinite).sort((a, b) => a - b);
  const failures = values.length - costs.length;
  const step = (FAILED_LANE.to - FAILED_LANE.from - size) / Math.max(1, failures - 1);
  const [from, to] = [placeOf(spread.q1), placeOf(spread.q3)];
  return [
    ...costs.map((cost) => doneMark(placeOf(cost) - size / 2, y + 2, size)),
    ...Array.from({ length: failures }, (_, index) =>
      failedMark(FAILED_LANE.from + index * step, y + 2, size),
    ),
    box(from - 1, y + MARK + 4, to - from + 2, 4),
    box(placeOf(spread.median) - 1.5, y - 2, 3, MARK + 12),
  ];
}

const CAPTION: Readonly<Record<Measure['kind'], string>> = {
  success: 'Success: a run passed all its checks, or it did not. More is better.',
  cost: 'Cost of a successful run in US$. Less is better, and a failed run ranks as the dearest.',
};

function dearestRun({ arms }: ScenarioVerdict): number {
  const costs = [...arms.with.values, ...arms.without.values].filter(Number.isFinite);
  return Math.max(...costs, 0) || 1;
}

function armRow(y: number, verdict: ScenarioVerdict, arm: (typeof ARMS)[number]): string[] {
  const { measure, arms } = verdict;
  const summary = arms[arm];
  const { runs, successes, leftOut, spread } = summary;
  const notCounted = leftOut.length === 0 ? '' : `, ${String(leftOut.length)} more not counted`;
  return [
    text(LEFT, y + 12, `${arm} the kit`),
    ...(measure.kind === 'cost' ? costRow(y, summary, dearestRun(verdict)) : successRow(y, summary)),
    text(TEXT_AT, y + 7, `${String(successes)} of ${String(runs)} succeeded${notCounted}`),
    text(TEXT_AT, y + 23, measureText(measure, spread), 'small'),
  ];
}

function costScale(y: number, verdict: ScenarioVerdict): string[] {
  if (verdict.measure.kind !== 'cost') return [];
  return [
    text(PLOT.from, y, 'US$0', 'small'),
    text(PLOT.to - 60, y, dollars(dearestRun(verdict)), 'small'),
    text(FAILED_LANE.from + 4, y, 'failed', 'small'),
  ];
}

function panel(verdict: ScenarioVerdict, index: number): string[] {
  const top = HEADER + index * PANEL;
  return [
    `<path d="M${at(LEFT)} ${at(top)}H${at(WIDTH - LEFT)}" class="rule"/>`,
    text(LEFT, top + 24, verdict.scenario, 'name'),
    textEndingAt(WIDTH - LEFT, top + 24, OUTCOME_TEXT[verdict.outcome]),
    text(LEFT, top + 42, CAPTION[verdict.measure.kind], 'small'),
    ...ARMS.flatMap((arm, row) => armRow(top + 56 + row * 36, verdict, arm)),
    ...costScale(top + 134, verdict),
  ];
}

function legend(y: number): string[] {
  return [
    doneMark(LEFT, y - 10, 11),
    text(LEFT + 18, y, 'a run that succeeded', 'small'),
    failedMark(LEFT + 156, y - 10, 11),
    text(LEFT + 174, y, 'a run that failed', 'small'),
    box(LEFT + 286, y - 6, 26, 4),
    text(LEFT + 320, y, 'the middle half of the runs (IQR)', 'small'),
    box(LEFT + 528, y - 12, 3, 15),
    text(LEFT + 538, y, 'median cost', 'small'),
  ];
}

// One stamp in every panel, so that a cropped picture still says it.
function stamps(count: number): string[] {
  return Array.from({ length: count }, (_, index) => {
    const y = HEADER + index * PANEL + 92;
    return `<text x="${at(WIDTH / 2)}" y="${at(y)}" text-anchor="middle" transform="rotate(-6 ${at(WIDTH / 2)} ${at(y)})" class="stamp">MADE-UP DATA</text>`;
  });
}

function headline(verdict: Verdict): string {
  const count = (outcome: Outcome): number => scenariosWith(verdict, outcome).length;
  const open = count('no verdict') === 0 ? '' : `, ${String(count('no verdict'))} no verdict`;
  const outcomes = `${String(count('better'))} better, ${String(count('worse'))} worse, ${String(count('no difference'))} no difference${open}`;
  return `${verdict.madeUp ? 'Made-up data: ' : ''}${String(verdict.scenarios.length)} tasks with the kit: ${outcomes}`;
}

/** Draws the verdict as an SVG. The same results file always gives the same bytes. */
export function chartSvg(verdict: Verdict): string {
  const { scenarios, model, claudeVersion, commit, madeUp } = verdict;
  const height = HEADER + scenarios.length * PANEL + FOOTER;
  const setup = `${runsPerArm(verdict)} runs per task and arm, ${model}, Claude Code ${claudeVersion}, ${daysText(verdict)}, commit ${commit.slice(0, 8)}`;
  const summary = scenarios.map(({ scenario, outcome }) => `${scenario}: ${outcome}`).join('; ');
  const gate = [gateText(verdict), earlyText(verdict)].join(' ').trimEnd();
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${at(WIDTH)}" height="${at(height)}" viewBox="0 0 ${at(WIDTH)} ${at(height)}" role="img" aria-labelledby="t d">`,
    `<title id="t">${escaped(headline(verdict))}</title>`,
    `<desc id="d">${escaped(`${setup}. ${summary}. ${gate}`)}</desc>`,
    `<style>\n${STYLE}\n</style>`,
    `<rect x="0.5" y="0.5" width="${at(WIDTH - 1)}" height="${at(height - 1)}" rx="8" class="card"/>`,
    text(LEFT, 36, headline(verdict), 'title'),
    text(LEFT, 60, setup, 'small'),
    text(LEFT, 82, gate),
    ...scenarios.flatMap(panel),
    ...legend(height - 18),
    ...(madeUp ? stamps(scenarios.length) : []),
    '</svg>',
  ];
  return `${lines.join('\n')}\n`;
}
