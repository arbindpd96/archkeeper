import { describe, expect, it } from 'vitest';
import { chartSvg } from '../benchmarks/verdict/chart.js';
import { reportText } from '../benchmarks/verdict/report.js';
import { readResults, type ResultLine } from '../benchmarks/verdict/results-file.js';
import type { ScenarioVerdict } from '../benchmarks/verdict/verdict.js';
import { jsonl, startOf, verdictOn } from './bench-verdict-helpers.js';

const problemsOf = (lines: readonly ResultLine[]): readonly string[] => readResults(jsonl(lines)).problems;
const recallOf = (lines: readonly ResultLine[]): ScenarioVerdict | undefined =>
  verdictOn(lines).scenarios.find(({ scenario }) => scenario === 'decision-recall');

type Session = Pick<ResultLine, 'scenario' | 'arm' | 'run'>;
const isSession =
  ({ scenario, arm, run }: Session) =>
  (line: ResultLine): boolean =>
    line.scenario === scenario && line.arm === arm && line.run === run;
const isRecall = ({ scenario }: ResultLine): boolean => scenario === 'decision-recall';

// Even runs hold the arm without the kit first, and reuse comes second of the four scenarios.
const stoppedInsideReuse10 = (lines: readonly ResultLine[]): ResultLine[] =>
  lines.filter(
    ({ scenario, arm, run }) =>
      run < 10 || scenario === 'decision-recall' || (scenario === 'reuse' && arm === 'without'),
  );

describe('runs taken out of a file or repeated in it', () => {
  it('refuses a start that lacks the last pair of one scenario', () => {
    // 6 against 1 of 11 is no difference (p = 0.06); without the last pair, 5 against 0 of 10 would be better.
    const whole = startOf('a', 11, { 'decision-recall': [6, 1] });
    expect(recallOf(whole)?.outcome).toBe('no difference');
    expect(problemsOf(whole.filter((line) => !isRecall(line) || line.run !== 11))).toEqual([
      'start a: decision-recall with the kit lacks run 11, though the start went on after that',
      'start a: decision-recall without the kit lacks run 11, though the start went on after that',
    ]);
  });

  it('says that a start ended early when the last pair of every scenario is gone', () => {
    const whole = startOf('a', 11, { 'decision-recall': [8, 2] });
    const cut = verdictOn(whole.filter(({ run }) => run !== 11));
    expect(reportText(cut)).toContain(
      'Start a planned 11 runs per arm and ENDED EARLY: 80 of 88 sessions are here.',
    );
    expect(chartSvg(cut)).toContain('Starts that ended early: 1 of 1.</text>');
    expect(reportText(verdictOn(whole))).toContain('Start a planned 11 runs per arm and held them all.');
    expect(chartSvg(verdictOn(whole))).not.toContain('ended early');
  });

  it('refuses two joined starts when one lacks pairs that the other has', () => {
    const joined = [...startOf('a', 12), ...startOf('b', 12)];
    expect(problemsOf(joined)).toEqual([]);
    expect(
      problemsOf(joined.filter((line) => line.start !== 'a' || !isRecall(line) || line.run > 2)),
    ).toEqual([
      'start a: decision-recall with the kit lacks run 1, 2, though the start went on after that',
      'start a: decision-recall without the kit lacks run 1, 2, though the start went on after that',
    ]);
  });

  it('refuses two starts whose half pairs would make up a whole one', () => {
    const joined = [...startOf('a', 12), ...startOf('b', 12)];
    const halves = joined.filter(
      (line) => !isRecall(line) || line.run !== 1 || (line.start === 'a') === (line.arm === 'without'),
    );
    expect(problemsOf(halves)).toEqual([
      'start a: decision-recall with the kit lacks run 1, though the start went on after that',
      'start b: decision-recall without the kit lacks run 1, though the start went on after that',
    ]);
  });

  it('refuses a run that comes twice, with its keys in another order or another result', () => {
    const lines = startOf('a', 10);
    // Repeated in both arms, so that the arms stay even: line 1 is the first run with the kit, line 11 the one without.
    const pair = lines.filter((line) => isRecall(line) && line.run === 1);
    const turned = pair.map((line) => Object.fromEntries(Object.entries(line).reverse()) as ResultLine);
    const repeated = [
      'line 81 repeats line 1: the same run of the same start',
      'line 82 repeats line 11: the same run of the same start',
    ];
    expect(problemsOf([...lines, ...turned])).toEqual(repeated);
    expect(problemsOf([...lines, ...pair.map((line) => ({ ...line, costUsd: 9 }))])).toEqual(repeated);
  });
});

describe('the schema of a line', () => {
  it('may be the first or the second, and no other', () => {
    const whole = jsonl(startOf('a', 10));
    expect(readResults(whole.replaceAll('"schema":2', '"schema":1')).problems).toEqual([]);
    expect(readResults(whole.replace('"schema":2', '"schema":3')).problems).toEqual([
      'line 1 is not a whole results line',
    ]);
  });
});

describe('what a start says about itself', () => {
  it('refuses the trial, which planned one run per arm', () => {
    expect(problemsOf([...startOf('trial', 1), ...startOf('a', 10)])).toEqual([
      'start trial planned 1 run per arm, so it is a trial: publish it, but judge a copy without it',
    ]);
  });

  it('refuses a run beyond the planned ones, and two plans in one start', () => {
    const lines = startOf('a', 11);
    expect(problemsOf(lines.map((line) => ({ ...line, plannedRuns: 10 })))).toContain(
      'start a planned 10 runs per arm, but holds run 11',
    );
    expect(
      problemsOf(lines.map((line, index) => (index === 0 ? { ...line, plannedRuns: 12 } : line))),
    ).toContain('start a names several numbers of planned runs: 12, 11');
  });
});

describe('a start that stopped inside a pair', () => {
  const stopped = stoppedInsideReuse10(startOf('a', 10));
  const joined = [...stopped, ...startOf('b', 10)];

  it('loses only the half pair at its end, which the report names with its reason', () => {
    expect(problemsOf(joined)).toEqual([]);
    const reuse = verdictOn(joined).scenarios.find(({ scenario }) => scenario === 'reuse');
    expect(reuse?.arms.without).toMatchObject({ runs: 19 });
    expect(reuse?.arms.with).toMatchObject({ runs: 19, leftOut: [] });
    const text = reportText(verdictOn(joined));
    expect(text).toContain(
      'run 10 of start a does not count: the start stopped before the same run in the other arm',
    );
    expect(text).toContain('Start a planned 10 runs per arm and ENDED EARLY: 75 of 80 sessions are here.');
  });

  it('keeps the reason the run had already', () => {
    const last = isSession({ scenario: 'reuse', arm: 'without', run: 10 });
    const leaked = joined.map((line) =>
      line.start === 'a' && last(line) ? { ...line, counted: false, reason: 'a secret' } : line,
    );
    expect(reportText(verdictOn(leaked))).toContain('run 10 of start a does not count: a secret');
  });

  it('is still refused when the half pair is anywhere else', () => {
    const middle = isSession({ scenario: 'reuse', arm: 'with', run: 4 });
    expect(problemsOf(joined.filter((line) => line.start !== 'a' || !middle(line)))).toEqual([
      'start a: reuse with the kit lacks run 4, though the start went on after that',
    ]);
  });

  it('is still refused when the half that is left is the one that runs second', () => {
    const swapped = joined.map((line) =>
      line.start === 'a' && isSession({ scenario: 'reuse', arm: 'without', run: 10 })(line)
        ? { ...line, arm: 'with' as const }
        : line,
    );
    expect(problemsOf(swapped)).toEqual([
      'start a: reuse without the kit lacks run 10, though the start went on after that',
    ]);
  });
});

describe("a start that the account's limit ended", () => {
  const AT_LIMIT = { counted: false, ended: 'account_limit', reason: "the account's limit was reached" };
  const isLast = isSession({ scenario: 'decision-recall', arm: 'with', run: 2 });
  const isFirst = isSession({ scenario: 'decision-recall', arm: 'without', run: 2 });
  // The second pair of decision-recall holds the arm without the kit first, and is the fifth of the start.
  const limited = (start: string, also: Partial<ResultLine> = {}): ResultLine[] =>
    startOf(start, 10)
      .filter((line) => line.run === 1 || isFirst(line) || isLast(line))
      .map((line) => (isLast(line) ? { ...line, ...AT_LIMIT } : isFirst(line) ? { ...line, ...also } : line));
  const three = (also?: Partial<ResultLine>): ResultLine[] =>
    ['a', 'b', 'c'].flatMap((start) => limited(start, also));
  const whole = startOf('whole', 10, { 'decision-recall': [10, 0] });

  it('loses that pair in both arms, and no number of them takes the verdict away', () => {
    const lines = [...three(), ...whole];
    expect(problemsOf(lines)).toEqual([]);
    const recall = recallOf(lines);
    expect(recall?.outcome).toBe('better');
    expect(recall?.arms.with).toMatchObject({ runs: 13, successes: 10 });
    expect(recall?.arms.without).toMatchObject({ runs: 13, successes: 0 });
  });

  it('is named in the report, apart from the runs that do not count', () => {
    const text = reportText(verdictOn([...three(), ...whole]));
    expect(text).toContain('with the kit: 13 runs count, 0 do not; 10 succeeded');
    const left = 'run 2 of start a is left out and held against neither arm: ';
    expect(text).toContain(`${left}the account's limit was reached`);
    expect(text).toContain(`${left}the account's limit ended the same run in the other arm`);
  });

  it('may end in the first run of a pair', () => {
    const lines = three().flatMap((line) => {
      if (isLast(line)) return [];
      return [isFirst(line) ? { ...line, ...AT_LIMIT } : line];
    });
    expect(problemsOf([...lines, ...whole])).toEqual([]);
    expect(recallOf([...lines, ...whole])).toMatchObject({
      outcome: 'better',
      arms: { with: { runs: 13, leftOut: [] }, without: { runs: 13 } },
    });
  });

  it('still holds a fault of the other run in the pair against its arm', () => {
    const lines = [...three({ counted: false, reason: 'the session was killed' }), ...whole];
    expect(recallOf(lines)?.outcome).toBe('no verdict');
  });

  it('is refused when it went on after that, so that no bad run can be called one', () => {
    const lines = whole.map((line) => (isLast(line) ? { ...line, ...AT_LIMIT } : line));
    expect(problemsOf(lines)).toContain(
      "start whole: the account's limit ended run 2 of decision-recall with the kit, though the start went on after that",
    );
  });

  it('is refused when it still held the other run of the pair', () => {
    const lines = startOf('a', 10)
      .filter((line) => line.run === 1 || isFirst(line) || isLast(line))
      .map((line) => (isFirst(line) ? { ...line, ...AT_LIMIT } : line));
    expect(problemsOf([...lines, ...whole])).toEqual([
      "start a: the account's limit ended run 2 of decision-recall without the kit, though the start went on after that",
    ]);
  });
});

describe('a run on another model or version', () => {
  const change = { model: 'other', claudeVersion: '9.9.8' };
  const withFirst = (overrides: Partial<ResultLine>): ResultLine[] =>
    startOf('a', 11).map((line, index) => (index === 0 ? { ...line, ...overrides } : line));

  it('makes no mixture when it does not count, and still does when it counts', () => {
    expect(problemsOf(withFirst({ ...change, counted: false, reason: 'another version' }))).toEqual([]);
    expect(problemsOf(withFirst(change))).toEqual([
      'it mixes models: other, test-model',
      'it mixes versions of Claude Code: 9.9.8, 9.9.9',
    ]);
  });
});

describe('runs left out in one arm', () => {
  // The first runs of an arm fail, so the ones killed here are never successes.
  const killed = (arm: ResultLine['arm'], runs: number): ResultLine[] =>
    startOf('a', 13, { 'decision-recall': arm === 'with' ? [10, 0] : [0, 10], reuse: [13, 0] }).map((line) =>
      isRecall(line) && line.arm === arm && line.run <= runs
        ? { ...line, counted: false, reason: 'the session was killed: ETIMEDOUT' }
        : line,
    );

  it.each([
    ['with', 'better'],
    ['without', 'worse'],
  ] as const)(
    'leaves the verdict alone up to two %s the kit, and takes it away from three',
    (arm, outcome) => {
      expect(recallOf(killed(arm, 2))?.outcome).toBe(outcome);
      expect(recallOf(killed(arm, 3))?.outcome).toBe('no verdict');
    },
  );

  it('does not count towards the gate, and is named in the report and the chart', () => {
    expect(verdictOn(killed('with', 2)).met).toBe(true);
    const open = verdictOn(killed('with', 3));
    expect(open.met).toBe(false);
    expect(reportText(open)).toContain(
      'Follow an earlier decision (decision-recall): NO RESULT\n  No result: more than 2 runs of an arm',
    );
    expect(reportText(open)).toContain('Better: reuse. Worse: none. No result: decision-recall.');
    expect(chartSvg(open)).toContain('class="badge">No result</text>');
    expect(chartSvg(open)).toContain('>Too many runs did not count, so this decides nothing.</text>');
    expect(chartSvg(open)).toContain('>Runs that do not count: 3 with, 0 without.</text>');
    expect(chartSvg(open)).toContain(
      'Better in 1 of 4 tasks, worse in 0, no clear difference in 2, no result in 1</title>',
    );
  });
});
