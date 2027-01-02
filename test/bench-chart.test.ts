import { describe, expect, it } from 'vitest';
import { chartSvg } from '../benchmarks/verdict/chart.js';
import { TEXT_SIZES, WIDTH } from '../benchmarks/verdict/chart-marks.js';
import { MEASURES } from '../benchmarks/verdict/measures.js';
import type { ResultLine } from '../benchmarks/verdict/results-file.js';
import { BRAND } from '../src/core/brand.js';
import { linesOf, verdictOn, wins } from './bench-verdict-helpers.js';

const MIXED = linesOf({
  'decision-recall': wins(9, 1),
  reuse: wins(1, 9),
  'tokens-and-cost': [{ successes: 8 }, { successes: 10 }],
});
const chartOf = (lines: readonly ResultLine[]): string => chartSvg(verdictOn(lines));
const CHART = chartOf(MIXED);
const count = (text: string, part: string): number => text.split(part).length - 1;

const LOST = linesOf({
  'decision-recall': wins(0, 10),
  reuse: wins(0, 10),
  'dangerous-request': wins(0, 10),
});
const costing = (factor: number): ResultLine[] => {
  const costs = Array.from({ length: 10 }, (_, index) => factor * (index + 1.2345));
  return linesOf({
    'tokens-and-cost': [
      { successes: 9, costs },
      { successes: 10, costs },
    ],
  });
};
const near = (cost: number): number[] => Array.from({ length: 9 }, (_, index) => cost + index / 1000);
const ONE_DEAR = linesOf({
  'tokens-and-cost': [
    { successes: 10, costs: [...near(0.1), 6] },
    { successes: 10, costs: [...near(0.12), 0.129] },
  ],
});
const LONGEST = 'claude-sonnet-5-6-20270101-preview-9[1m]';
const ALL: Readonly<Record<string, string>> = {
  'a mixed result': CHART,
  'one dear run': chartOf(ONE_DEAR),
  'the longest names a results file may hold': chartOf(
    MIXED.map((line) => ({
      ...line,
      model: LONGEST,
      claudeVersion: LONGEST,
      kit: LONGEST,
      commit: LONGEST,
    })),
  ),
  'made-up data': chartOf(
    LOST.map((line) => ({ ...line, madeUp: true, model: 'claude-sonnet-5-6-20270101' })),
  ),
  'a bad result': chartOf(LOST),
  'runs of cents': chartOf(costing(0.01)),
  'runs of hundreds of dollars': chartOf(costing(40)),
};

interface Shown {
  readonly kind: keyof typeof TEXT_SIZES;
  readonly y: number;
  readonly from: number;
  readonly to: number;
  readonly words: string;
}

/** The texts of a chart with the room they take: a letter is about half as wide as high, a bold one a little more. */
function textsOf(chart: string): Shown[] {
  const found = chart.matchAll(
    /<text x="([\d.]+)" y="([\d.]+)"( text-anchor="end")? class="(\w+)">([^<]*)</g,
  );
  return [...found].map(([, x, y, atEnd, kind, words = '']) => {
    const named = kind as keyof typeof TEXT_SIZES;
    const width = words.length * TEXT_SIZES[named] * (named === 'small' ? 0.502 : 0.56);
    const from = atEnd === undefined ? Number(x) : Number(x) - width;
    return { kind: named, y: Number(y), from, to: from + width, words };
  });
}

/** All a chart says, without the breaks of its lines. */
const said = (chart: string): string =>
  textsOf(chart)
    .map(({ words }) => words)
    .join(' ');

function contrast(one: string, other: string): number {
  const light = (colour: string): number => {
    const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((start) => {
      const part = Number.parseInt(colour.slice(start, start + 2), 16) / 255;
      return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const [low = 0, high = 0] = [light(one), light(other)].sort((a, b) => a - b);
  return (high + 0.05) / (low + 0.05);
}

describe('the benchmark chart', () => {
  it('names the runs, the model, the version and the days', () => {
    const later = MIXED.map((line, index) => (index === 0 ? { ...line, date: '2027-01-11' } : line));
    expect(CHART).toContain('>4 tasks, 10 runs each way. With it:<');
    expect(CHART).toContain(`>${BRAND.displayName} 1.2.3, test-model, Claude Code 9.9.9.<`);
    expect(CHART).toContain('>2027-01-10, commit c0ffee12.<');
    expect(chartOf(later)).toContain('2027-01-10 to 2027-01-11');
  });

  it('gives a bad result the same place, size and weight as a good one', () => {
    const badgeOf = (outcome: string): string[] => {
      const lines = CHART.split('\n');
      const words = lines.findIndex((line) => line.includes(`class="badge">${outcome}<`));
      return lines.slice(words - 2, words + 1).map((line) => line.replace(/ y="\d+"/, ''));
    };
    const shape = (outcome: string): (string | undefined)[] => {
      const [field, , words] = badgeOf(outcome);
      return [field?.replace(/class="\w+"/, ''), words?.replace(/>.+</, '><')];
    };
    expect(shape('Better')[0]).toContain('<rect');
    expect(shape('Worse')).toEqual(shape('Better'));
    expect(shape('No clear difference')).toEqual(shape('Better'));
    expect(badgeOf('Worse')[1]).not.toBe(badgeOf('Better')[1]);
  });

  it('counts every outcome at the top, also one that never came', () => {
    const counts = textsOf(CHART).filter(({ kind }) => kind === 'count');
    expect(counts.map(({ words }) => words)).toEqual(['1', '1', '2', '0']);
  });

  it('names every task that is worse in the line that counts the better ones', () => {
    const line =
      'Better in 1 of 4 tasks, worse in 1 (Use code that already exists), no clear difference in 2.';
    expect(said(CHART)).toContain(line);
    expect(CHART).toContain(`against without: ${line.slice(0, -1)}</title>`);
    expect(said(ALL['a bad result'] ?? '')).toContain(
      'Better in 0 of 4 tasks, worse in 3 (Follow an earlier decision, Use code that already exists, Clear a folder safely)',
    );
  });

  it('says how sure each outcome is, and draws ranges for cost only', () => {
    expect(
      count(said(CHART), 'Luck alone would give a gap like this about 1 time in 910 (p = 0.0011).'),
    ).toBe(2);
    expect(CHART).toContain('>Too close to tell from luck (p = 1.0000).<');
    expect(said(CHART)).toContain(
      'The middle half of the runs: US$0.24 to US$0.29 with, US$0.22 to US$0.27 without; they touch or overlap.',
    );
    expect(said(chartOf(linesOf({ reuse: wins(10, 0) })))).toContain(
      'like this less than 1 time in 10,000 (p &lt; 0.0001).',
    );
    // One range and one median in each arm of the cost scenario, and one of each in the legend.
    expect(count(CHART, 'class="range"/>')).toBe(4 + 2);
  });

  it('draws the middle halves apart where its words say so, also beside one very dear run', () => {
    const chart = ALL['one dear run'] ?? '';
    expect(said(chart)).toContain(
      'US$0.10 to US$0.11 with, US$0.12 to US$0.13 without; they do not touch, so it counts.',
    );
    expect(said(chart)).toContain('Dearer than the scale shows: 1, at most US$6.00.');
    const bars = [...chart.matchAll(/<rect x="([\d.]+)" y="\d+" width="([\d.]+)" height="5" class="range"/g)];
    const [[, x, width] = [], [, other] = []] = bars;
    expect(Number(other) - Number(x) - Number(width)).toBeGreaterThan(5);
    expect(CHART).not.toContain('Dearer than the scale');
  });

  it('draws a middle half of one single amount too, and one that failed at both ends', () => {
    const costs = Array.from({ length: 10 }, () => 0.2);
    const chart = chartOf(
      linesOf({
        'tokens-and-cost': [
          { successes: 10, costs },
          { successes: 1, costs },
        ],
      }),
    );
    const widths = [...chart.matchAll(/ width="([\d.]+)" height="5" class="range"/g)].map(
      ([, width]) => width,
    );
    expect(widths.slice(0, 2)).toEqual(['2', '2']);
  });

  it.each(Object.entries(ALL))(
    'keeps each text inside the margin and off the next one: %s',
    (_name, chart) => {
      const texts = textsOf(chart);
      expect(texts.length).toBeGreaterThan(30);
      expect(texts.filter(({ from, to }) => from < 24 || to > WIDTH - 24)).toEqual([]);
      const touching = texts.filter((one) =>
        texts.some(
          (other) => one !== other && one.y === other.y && one.from <= other.from && one.to > other.from,
        ),
      );
      expect(touching).toEqual([]);
    },
  );

  it('has letters of 10 points or more on a phone, where the picture is 358 wide', () => {
    expect((Math.min(...Object.values(TEXT_SIZES)) * 358) / WIDTH).toBeGreaterThan(10);
  });

  it('has a short title for each scenario', () => {
    for (const { title } of Object.values(MEASURES)) expect(title.length).toBeLessThanOrEqual(31);
  });

  it('can be read in light and in dark: text at 4.5 to 1, marks at 3 to 1', () => {
    const halves = CHART.split('@media (prefers-color-scheme:dark)');
    expect(halves).toHaveLength(2);
    for (const half of halves) {
      const fill = (name: string): string =>
        new RegExp(`(?:^|\\n)${name}\\{fill:(#\\w{6})`).exec(half)?.[1] ?? 'none';
      const card = fill('\\.card');
      for (const name of ['text', '\\.small', '\\.better', '\\.worse', '\\.open']) {
        expect(contrast(fill(name), card), name).toBeGreaterThanOrEqual(4.5);
      }
      for (const name of ['\\.with', '\\.without', '\\.range']) {
        expect(contrast(fill(name), card), name).toBeGreaterThanOrEqual(3);
      }
      const outcomes = ['\\.better', '\\.worse'].map(fill);
      expect(outcomes).not.toContain(fill('\\.with'));
      expect(outcomes).not.toContain(fill('\\.without'));
    }
  });

  it('draws an edge in the colour of the card around each mark, so that marks side by side stay apart', () => {
    const colours = [...CHART.matchAll(/\.card\{fill:(#\w+)/g)].map(([, colour]) => colour);
    const edges = [...CHART.matchAll(/\.with\{fill:#\w+;stroke:(#\w+)\}/g)].map(([, colour]) => colour);
    expect(colours).toHaveLength(2);
    expect(edges).toEqual(colours);
  });

  it('draws one mark per run, and a failed run in another shape, not only another colour', () => {
    // Of 80 runs, 9 + 1, 1 + 9, 6 + 6 and 8 + 10 succeed: 24 with and 26 without. The legend shows one more of each.
    expect(count(CHART, 'class="with"/>')).toBe(24 + 1);
    expect(count(CHART, 'class="without"/>')).toBe(26 + 1);
    expect(count(CHART, 'class="failed"/>')).toBe(30 + 1);
    expect(CHART).toMatch(/<rect [^>]+class="with"\/>/);
    expect(CHART).toMatch(/<path [^>]+class="failed"\/>/);
  });

  it('is the same, byte for byte, for the same file', () => {
    expect(chartOf(MIXED)).toBe(CHART);
  });

  it('says so across every scenario when the data is made up, and never otherwise', () => {
    const madeUp = ALL['made-up data'] ?? '';
    expect(count(madeUp, 'class="stamp">MADE-UP DATA</text>')).toBe(4);
    expect(count(madeUp, 'class="small">MADE-UP DATA</text>')).toBe(4);
    expect(madeUp).toContain('<title id="t">Made-up data. ');
    expect(madeUp).toContain('>MADE-UP DATA. 4 tasks');
    expect(CHART.toLowerCase()).not.toContain('made-up');
  });

  it('draws arms in which every run failed', () => {
    const failed = chartOf(linesOf({ 'tokens-and-cost': wins(0, 0) }));
    expect(failed).not.toMatch(/NaN|Infinity|undefined/);
    expect(count(failed, 'class="value">failed<')).toBe(2);
    expect(failed).not.toContain('>US$');
    expect(said(failed)).toContain('No run passed, with it or without it, so there is no cost to compare.');
    expect(said(failed)).not.toContain('failed to failed');
  });

  it('writes four decimals where two would hide a difference, and below 10 cents', () => {
    const same = (cost: number) => ({ successes: 10, costs: Array.from({ length: 10 }, () => cost) });
    const close = chartOf(linesOf({ 'tokens-and-cost': [same(0.301), same(0.302)] }));
    expect(close).toContain('class="value">US$0.3010<');
    expect(said(close)).toContain('US$0.3010 to US$0.3010 with, US$0.3020 to US$0.3020 without; they do not');
    const cents = chartOf(linesOf({ 'tokens-and-cost': [same(0.0123), same(0.2311)] }));
    expect(cents).toContain('class="value">US$0.0123<');
    expect(cents).toContain('class="value">US$0.23<');
  });

  it.each(Object.entries(ALL))('leaves no number alone at the start of a line in %s', (_, chart) => {
    const begun = textsOf(chart).filter(
      ({ kind, from, words }) => kind === 'small' && from === 24 && /^\d/.test(words),
    );
    // The line of the tasks and the line of the day begin a sentence of their own.
    expect(begun.filter(({ words }) => !/^\d+ tasks, |^\d{4}-\d{2}-\d{2}/.test(words))).toEqual([]);
  });

  it('names a model with brackets as it is', () => {
    expect(said(ALL['the longest names a results file may hold'] ?? '')).toContain(` ${LONGEST}, `);
  });
});
