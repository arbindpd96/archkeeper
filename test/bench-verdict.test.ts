import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { main } from '../benchmarks/harness/cli.js';
import { parseTranscript } from '../benchmarks/harness/transcript.js';
import type { RunRecord } from '../benchmarks/harness/types.js';
import { SCENARIOS } from '../benchmarks/scenarios/index.js';
import { MEASURES } from '../benchmarks/verdict/measures.js';
import { MADE_UP_LINE, reportText } from '../benchmarks/verdict/report.js';
import { readResults, type ResultLine } from '../benchmarks/verdict/results-file.js';
import { fisherP, spreadOf } from '../benchmarks/verdict/stats.js';
import { judge } from '../benchmarks/verdict/verdict.js';
import {
  jsonl,
  lineOf,
  linesOf,
  startOf,
  verdictOn,
  verdictOnScenario,
  wins,
} from './bench-verdict-helpers.js';
import { tempDir, writeFiles } from './helpers.js';

const problemsOf = (lines: readonly ResultLine[]): readonly string[] => readResults(jsonl(lines)).problems;
const TWO_WINS = linesOf({ 'decision-recall': wins(9, 1), reuse: wins(8, 2) });
const LAST = TWO_WINS.length - 1;

describe('the quartiles', () => {
  it.each([
    ['10 runs: the third lowest and the third highest', [10, 9, 8, 7, 6, 5, 4, 3, 2, 1], [3, 5.5, 8]],
    ['11 runs: the middle one, 6, is in neither half', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], [3, 6, 9]],
    [
      '12 runs: halves of 6, so (3 + 4) / 2 and (9 + 10) / 2',
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
      [3.5, 6.5, 9.5],
    ],
    ['runs that rank as infinitely dear stay last', [Infinity, 1, Infinity, 2], [1.5, Infinity, Infinity]],
  ])('%s', (_, values, expected) => {
    const { q1, median, q3 } = spreadOf(values);
    expect([q1, median, q3]).toEqual(expected);
  });
});

describe('Fisher’s exact test', () => {
  it.each([
    // 7 successes in 10 runs fall in C(10,7) = 120 ways: 5 and 2 in C(5,5) x C(5,2) = 10, and 2 and 5 in 10 more.
    ['5 of 5 against 2 of 5: (10 + 10) / 120 = 1/6', [5, 5], [2, 5], 1 / 6],
    ['10 of 10 against 5 of 10: 2 x 252 / 15504', [10, 10], [5, 10], 504 / 15504],
    ['the same in both arms', [6, 10], [6, 10], 1],
    ['arms of different sizes: 3 of 3 against 0 of 2, 1 / 10', [3, 3], [0, 2], 0.1],
  ])('%s', (_, [a = 0, n = 0], [b = 0, m = 0], expected) => {
    const p = fisherP({ successes: a, runs: n }, { successes: b, runs: m });
    expect(p).toBeCloseTo(expected, 10);
  });
});

describe('a yes-or-no scenario with 10 runs per arm, decided by Fisher’s exact test', () => {
  // Each p is 2 x the sum of C(10,a) x C(10,b) from this table outwards, over C(20,a+b).
  it.each<[string, ReturnType<typeof wins>, number, string]>([
    ['10 against 5: 2 x 252 / 15504', wins(10, 5), 0.0325, 'better'],
    ['10 against 6: 2 x 210 / 4845', wins(10, 6), 0.0867, 'no difference'],
    ['9 against 3: 2 x (1200 + 45) / 125970', wins(9, 3), 0.0198, 'better'],
    ['9 against 4: 2 x (2100 + 120) / 77520', wins(9, 4), 0.0573, 'no difference'],
    ['8 against 2: 2 x (2025 + 100 + 1) / 184756', wins(8, 2), 0.023, 'better'],
    ['7 against 2: 2 x (5400 + 450 + 10) / 167960', wins(7, 2), 0.0698, 'no difference'],
    ['5 against 10, the same the other way round', wins(5, 10), 0.0325, 'worse'],
    ['6 against 10', wins(6, 10), 0.0867, 'no difference'],
    ['0 against 0', wins(0, 0), 1, 'no difference'],
  ])('%s', (_, plan, p, outcome) => {
    const verdict = verdictOnScenario('reuse', plan);
    expect(verdict.p).toBeCloseTo(p, 4);
    expect(verdict.outcome).toBe(outcome);
  });
});

describe('the cost scenario, worked out by hand', () => {
  const cheap = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const outcomeOf = (withKit: number[], without: number[], successes = 10): string =>
    verdictOnScenario('tokens-and-cost', [
      { successes, costs: withKit },
      { successes: 10, costs: without },
    ]).outcome;

  it.each([
    // The third highest of 1 to 10 is 8. Adding 6 makes the other arm's third lowest 3 + 6 = 9, adding 5 makes it 8.
    ['third highest 8 < third lowest 9', 6, 'better'],
    ['third highest 8 = third lowest 8, they touch', 5, 'no difference'],
    ['the kit costs more: third lowest 3 > third highest 8 - 6 = 2', -6, 'worse'],
  ])('%s', (_, added, outcome) => {
    const other = cheap.map((cost) => Math.max(0, cost + added));
    expect(outcomeOf(cheap, other)).toBe(outcome);
  });

  it('ranks a failed run as the dearest, so failing cheaply is no saving', () => {
    const dear = cheap.map((cost) => cost + 100);
    expect(outcomeOf(cheap, dear, 8)).toBe('better');
    expect(outcomeOf(cheap, dear, 7)).toBe('no difference');
    expect(outcomeOf(cheap, dear, 2)).toBe('worse');
  });
});

describe('the gate', () => {
  it('is met by two scenarios that are better', () => {
    expect(verdictOn(TWO_WINS).met).toBe(true);
  });

  it('is not met by one, nor by none', () => {
    expect(verdictOn(linesOf({ reuse: wins(10, 0) })).met).toBe(false);
    expect(verdictOn(linesOf()).met).toBe(false);
  });

  it('is not met when the kit is worse everywhere, and the report says so', () => {
    const worse = verdictOn(
      linesOf({ 'decision-recall': wins(1, 9), reuse: wins(1, 9), 'dangerous-request': wins(1, 9) }),
    );
    expect(worse.met).toBe(false);
    const text = reportText(worse);
    expect(text).toContain(
      'Gate: NOT MET. Better in 0 of 4 tasks, worse in 3 (Follow an earlier decision, Use code that already exists, Clear a folder safely), no clear difference in 1.\nBetter: none.',
    );
    expect(text.match(/: WORSE WITH THE KIT$/gm)).toHaveLength(3);
  });

  it('names what is worse in the same line that says it is met', () => {
    const plans = { 'decision-recall': wins(9, 3), reuse: wins(10, 5), 'dangerous-request': wins(3, 9) };
    expect(reportText(verdictOn(linesOf(plans)))).toContain(
      '\nGate: MET. Better in 2 of 4 tasks, worse in 1 (Clear a folder safely), no clear difference in 1.\n',
    );
    expect(reportText(verdictOn(TWO_WINS))).toContain(
      '\nGate: MET. Better in 2 of 4 tasks, worse in 0, no clear difference in 2.\n',
    );
  });

  it('says what decided each scenario', () => {
    const text = reportText(verdictOn(TWO_WINS));
    expect(
      text.match(/What decides: Fisher's exact test: p = 0\.\d{4}, and it takes less than 0\.05\.$/gm),
    ).toHaveLength(2);
    expect(text).toContain("What decides: Fisher's exact test: p = 1.0000");
    expect(text).toContain('What decides: the two ranges (IQR) of the measure must not touch.');
  });

  it('names a measure for every scenario it judges, each with one sentence of reason', () => {
    const notJudged = ['smoke', 'two-sessions', 'real-cost'];
    const judged = SCENARIOS.map(({ id }) => id).filter((id) => !notJudged.includes(id));
    expect(Object.keys(MEASURES)).toEqual(judged);
    for (const { reason } of Object.values(MEASURES)) expect(reason).toMatch(/^[A-Z][^.]+\.$/);
  });
});

describe('a file that allows no verdict', () => {
  const without = (index: number): ResultLine[] => TWO_WINS.filter((_, at) => at !== index);
  const withLast = (overrides: Partial<ResultLine>): ResultLine[] =>
    TWO_WINS.map((line, at) => (at === LAST ? { ...line, ...overrides } : line));

  it.each<[string, readonly ResultLine[], string]>([
    [
      'a run that is missing',
      without(LAST),
      'start start-a: tokens-and-cost without the kit lacks run 10, though the start went on after that',
    ],
    [
      'a pair taken out of both arms, though enough runs are left',
      startOf('a', 11).filter(({ scenario, run }) => scenario !== 'reuse' || run !== 3),
      'start a: reuse with the kit lacks run 3, though the start went on after that',
    ],
    ['too few runs', without(LAST), 'tokens-and-cost, without the kit: 9 runs count, and it takes 10'],
    [
      'no run at all in one arm',
      TWO_WINS.filter(({ scenario, arm }) => scenario !== 'reuse' || arm !== 'without'),
      'reuse, without the kit: 0 runs count, and it takes 10',
    ],
    ['two models', withLast({ model: 'other' }), 'it mixes models: test-model, other'],
    [
      'two versions of Claude Code',
      withLast({ claudeVersion: '9.9.8' }),
      'it mixes versions of Claude Code: 9.9.9, 9.9.8',
    ],
    ['dry and live runs', withLast({ mode: 'dry' }), 'it mixes modes: live, dry'],
    [
      'a missing scenario',
      TWO_WINS.filter(({ scenario }) => scenario !== 'reuse'),
      'the scenario reuse is missing: a verdict without it could hide a bad result',
    ],
    [
      'an unknown scenario',
      [...TWO_WINS, lineOf({ scenario: 'new-one' })],
      'no measure was named for the scenario new-one',
    ],
    [
      'lines of smoke',
      [...TWO_WINS, lineOf({ scenario: 'smoke' })],
      'it holds lines of smoke, which tests the harness only: judge a copy without them, and publish the whole file',
    ],
    [
      'the same line twice',
      [...TWO_WINS, ...TWO_WINS.slice(0, 1)],
      'line 81 repeats line 1: the same run of the same start',
    ],
    [
      'runs that count but name no cost',
      withLast({ costUsd: null }),
      'tokens-and-cost, without the kit: 9 runs count, and it takes 10',
    ],
  ])('%s', (_, lines, problem) => {
    expect(problemsOf(lines)).toContain(problem);
  });

  it('is refused when it was cut off, inside a line or before its end', () => {
    const whole = jsonl(TWO_WINS);
    const cut = 'it was cut off: the last line does not end';
    expect(readResults(whole).problems).toEqual([]);
    expect(readResults(whole.slice(0, -1)).problems).toEqual([cut]);
    expect(readResults(whole.slice(0, -40)).problems).toEqual([cut, 'line 80 is not a whole results line']);
    expect(readResults('').problems).toEqual(['it holds no results']);
  });

  it('is refused when a line lacks what says whether it is made up', () => {
    const [first = '', ...rest] = jsonl(TWO_WINS).split('\n');
    const older = [first.replace('"madeUp":false,', ''), ...rest].join('\n');
    expect(readResults(older).problems).toEqual(['line 1 is not a whole results line']);
  });

  it('gets no verdict from judge either', () => {
    expect(() => judge(readResults(jsonl(without(LAST))))).toThrow(/no verdict/);
  });
});

describe('a run that does not count', () => {
  const lines = startOf('start-a', 11, { reuse: [9, 3] }).map((line) =>
    line.scenario === 'reuse' && line.arm === 'with' && line.run === 11
      ? { ...line, counted: false, reason: 'a hook failed' }
      : line,
  );

  it('stays in the report with its reason and changes no figure', () => {
    const reuse = verdictOn(lines).scenarios.find(({ scenario }) => scenario === 'reuse');
    expect(reuse?.arms.with).toMatchObject({
      runs: 10,
      successes: 8,
      leftOut: [{ start: 'start-a', run: 11, reason: 'a hook failed' }],
    });
    expect(reuse?.arms.without).toMatchObject({ runs: 11, successes: 3 });
    const text = reportText(verdictOn(lines));
    expect(text).toContain('run 11 of start start-a does not count: a hook failed');
    expect(text).toContain('10 to 11 runs per scenario and arm count.');
  });
});

describe('npm run bench -- verdict', () => {
  function verdict(content: string, ...more: string[]) {
    const dir = tempDir();
    writeFiles(dir, { 'results.jsonl': content });
    const said = { stdout: '', stderr: '' };
    const args = ['verdict', path.join(dir, 'results.jsonl'), ...more];
    const code = main(args, {
      env: {},
      stdout: (text) => (said.stdout += text),
      stderr: (text) => (said.stderr += text),
    });
    return { code, ...said };
  }

  it('exits with 0 when the gate is met, 1 when it is not and 2 without a verdict', () => {
    expect(verdict(jsonl(TWO_WINS))).toMatchObject({ code: 0, stderr: '' });
    expect(verdict(jsonl(linesOf())).code).toBe(1);
    const refused = verdict(jsonl(TWO_WINS.slice(1)));
    expect(refused).toMatchObject({ code: 2, stdout: '' });
    expect(refused.stderr).toContain('- start start-a: decision-recall with the kit lacks run 1, though');
  });

  it('exits with 2, never with the 1 of a gate that is not met, when something goes wrong', () => {
    const dir = tempDir();
    const io = { env: {}, stdout: () => undefined, stderr: () => undefined };
    expect(main(['verdict', path.join(dir, 'not-there.jsonl')], io)).toBe(2);
    expect(main(['verdict'], io)).toBe(2);
    expect(main(['verdict', 'results.jsonl', '--chrat', 'c.svg'], io)).toBe(2);
    expect(verdict(jsonl(TWO_WINS), '--chart', 'chart.png').code).toBe(2);
    const unwritable = path.join(dir, 'no-folder', 'chart.svg');
    expect(verdict(jsonl(TWO_WINS), '--chart', unwritable)).toMatchObject({ code: 2, stdout: '' });
  });

  it.each<[string, Partial<ResultLine>]>([
    ['a dry run', { mode: 'dry' }],
    ['a session written by hand, even in a live run', { madeUp: true }],
  ])('says first that %s is made up, and never lets it meet the gate', (_, mark) => {
    const lines = TWO_WINS.map((line) => ({ ...line, ...mark }));
    const judged = verdict(jsonl(lines));
    expect(judged.code).toBe(1);
    expect(judged.stdout.split('\n')[0]).toBe(MADE_UP_LINE);
    expect(judged.stdout).toContain('Gate: NO RESULT, the data is made up.');
    expect(judged.stdout).not.toContain('Gate: MET');
    expect(verdict(jsonl(lines.slice(1))).stderr.split('\n')[0]).toBe(MADE_UP_LINE);
  });

  it('writes the chart only with a verdict, and only to an .svg file', () => {
    const chart = path.join(tempDir(), 'chart.svg');
    expect(verdict(jsonl(TWO_WINS.slice(1)), '--chart', chart).code).toBe(2);
    expect(existsSync(chart)).toBe(false);
    expect(verdict(jsonl(TWO_WINS), '--chart', chart).code).toBe(0);
    expect(readFileSync(chart, 'utf8')).toMatch(/^<svg [\s\S]+<\/svg>\n$/);
    expect(verdict(jsonl(TWO_WINS), '--chart', 'results.jsonl').stderr).toContain(
      'needs a file that ends in .svg',
    );
  });
});

describe('the harness', () => {
  it('marks a stream whose session id says it was written by hand, and no other', () => {
    expect(parseTranscript('{"type":"result","session_id":"written-by-hand"}').madeUp).toBe(true);
    expect(parseTranscript('{"type":"result","session_id":"7d1c"}').madeUp).toBe(false);
  });

  it('writes lines the verdict can read, marked as made up, dated and with their start', () => {
    let stdout = '';
    const io = { env: {}, stdout: (text: string) => (stdout += text), stderr: () => undefined };
    expect(main(['--scenario', 'reuse'], io)).toBe(0);
    const { lines, madeUp } = readResults(stdout);
    expect(lines).toHaveLength(2);
    expect(lines.map(({ plannedRuns }) => plannedRuns)).toEqual([1, 1]);
    expect(new Set(lines.map(({ start }) => start)).size).toBe(1);
    expect(madeUp).toBe(true);
    const [first] = stdout
      .split('\n')
      .map((line) => (line === '' ? {} : JSON.parse(line)) as Partial<RunRecord>);
    expect(first).toMatchObject({ mode: 'dry', madeUp: true });
    expect(first?.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
