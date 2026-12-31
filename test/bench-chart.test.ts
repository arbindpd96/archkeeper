import { describe, expect, it } from 'vitest';
import type { ResultLine } from '../benchmarks/verdict/results-file.js';
import { chartSvg } from '../benchmarks/verdict/chart.js';
import { linesOf, verdictOn, wins } from './bench-verdict-helpers.js';

const MIXED = linesOf({
  'decision-recall': wins(9, 1),
  reuse: wins(1, 9),
  'tokens-and-cost': [{ successes: 8 }, { successes: 10 }],
});
const chartOf = (lines: readonly ResultLine[]): string => chartSvg(verdictOn(lines));
const CHART = chartOf(MIXED);
const count = (text: string, part: string): number => text.split(part).length - 1;

describe('the benchmark chart', () => {
  it('names the runs, the model, the version and the days', () => {
    const later = MIXED.map((line, index) => (index === 0 ? { ...line, date: '2027-01-11' } : line));
    expect(CHART).toContain(
      '10 runs per task and arm, test-model, Claude Code 9.9.9, 2027-01-10, commit c0ffee12<',
    );
    expect(chartOf(later)).toContain('2027-01-10 to 2027-01-11');
  });

  it('gives a bad result the same place, size and weight as a good one', () => {
    const outcomeOf = (words: string): string | undefined =>
      CHART.split('\n').find((line) => line.startsWith('<text') && line.includes(`>${words}<`));
    const place = (line: string | undefined): string | undefined =>
      line?.replace(/ y="\d+"/, '').replace(/>.+</, '><');
    expect(place(outcomeOf('BETTER WITH THE KIT'))).toBeDefined();
    expect(place(outcomeOf('WORSE WITH THE KIT'))).toBe(place(outcomeOf('BETTER WITH THE KIT')));
    expect(place(outcomeOf('NO DIFFERENCE'))).toBe(place(outcomeOf('BETTER WITH THE KIT')));
    expect(CHART).toContain('4 tasks with the kit: 1 better, 1 worse, 2 no difference<');
  });

  it('names the test that decides yes-or-no scenarios, and draws ranges for cost only', () => {
    expect(CHART).toContain("Fisher's exact test: p = 0.0011, and it takes less than 0.05.<");
    // One range and one median in each arm of the cost scenario, and one of each in the legend.
    expect(count(CHART, 'class="range"/>')).toBe(4 + 2);
    expect(count(CHART, '>median US$')).toBe(2);
  });

  it('keeps the text on costs inside the margin, whatever a run costs', () => {
    // Seen in the Mac's system font: 44 characters of this text are 287 wide.
    const perCharacter = 287 / 44;
    const ends = [0.01, 0.1, 1, 4, 40].flatMap((factor) => {
      const costs = Array.from({ length: 10 }, (_, index) => factor * (index + 1.2345));
      const arm = { successes: 10, costs };
      const chart = chartOf(linesOf({ 'tokens-and-cost': [arm, arm] }));
      const texts = [...chart.matchAll(/<text x="(\d+)"[^>]*>(median US[^<]+)</g)];
      return texts.map(([, x, words = '']) => Number(x) + words.length * perCharacter);
    });
    expect(ends).toHaveLength(10);
    expect(Math.max(...ends)).toBeLessThanOrEqual(900 - 28);
  });

  it('draws an edge in the colour of the card around each mark, so that marks side by side stay apart', () => {
    const colours = [...CHART.matchAll(/\.card\{fill:(#\w+)/g)].map(([, colour]) => colour);
    const edges = [...CHART.matchAll(/\.done\{fill:#\w+;stroke:(#\w+)\}/g)].map(([, colour]) => colour);
    expect(colours).toHaveLength(2);
    expect(edges).toEqual(colours);
  });

  it('draws one mark per run, and a failed run in another shape, not only another colour', () => {
    // Of 80 runs, 9 + 1, 1 + 9, 6 + 6 and 8 + 10 succeed, which makes 50. The legend shows one more of each kind.
    expect(count(CHART, 'class="done"/>')).toBe(50 + 1);
    expect(count(CHART, 'class="failed"/>')).toBe(30 + 1);
    expect(CHART).toMatch(/<rect [^>]+class="done"\/>/);
    expect(CHART).toMatch(/<path [^>]+class="failed"\/>/);
  });

  it('brings its own background, light and dark', () => {
    const [light = '', dark = ''] = CHART.split('@media (prefers-color-scheme:dark)');
    expect(light).toContain('.card{fill:#ffffff');
    expect(dark).toContain('.card{fill:#0d1117');
    expect(CHART).toContain('class="card"/>');
  });

  it('is the same, byte for byte, for the same file', () => {
    expect(chartOf(MIXED)).toBe(CHART);
  });

  it('says so across every scenario when the data is made up, and never otherwise', () => {
    const madeUp = chartOf(MIXED.map((line) => ({ ...line, madeUp: true })));
    expect(count(madeUp, 'class="stamp">MADE-UP DATA</text>')).toBe(4);
    expect(madeUp).toContain('<title id="t">Made-up data: ');
    expect(CHART.toLowerCase()).not.toContain('made-up');
  });

  it('draws arms in which every run failed', () => {
    const failed = chartOf(linesOf({ 'tokens-and-cost': wins(0, 0) }));
    expect(failed).not.toMatch(/NaN|Infinity|undefined/);
    expect(failed).toContain('median failed, IQR failed to failed');
  });

  it('escapes what the results file holds', () => {
    const hostile = chartOf(MIXED.map((line) => ({ ...line, model: '<script>"&' })));
    expect(hostile).toContain('&lt;script&gt;&quot;&amp;');
    expect(hostile).not.toContain('<script');
  });
});
