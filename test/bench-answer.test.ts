import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { main } from '../benchmarks/harness/cli.js';
import { type Answer, answerTo } from '../benchmarks/verdict/answer.js';
import { fill, REASONS, WORDS } from '../benchmarks/verdict/answer-words.js';
import { MEASURES } from '../benchmarks/verdict/measures.js';
import { MADE_UP_LINE } from '../benchmarks/verdict/report.js';
import type { ResultLine } from '../benchmarks/verdict/results-file.js';
import { BRAND } from '../src/core/brand.js';
import { jsonl, lineOf, linesOf, type ScenarioPlan, startOf, wins } from './bench-verdict-helpers.js';
import { REPO_ROOT, tempDir, writeFiles } from './helpers.js';

const KIT = BRAND.displayName;
const RUNS_AT = 'benchmarks/results/one';
/** 30 days after the one day of the made-up runs. */
const OVER = '2027-02-09';
const answer = (lines: readonly ResultLine[], today = OVER): Answer => answerTo(jsonl(lines), RUNS_AT, today);
const firstPart = ({ text }: Answer): string => text.split('\n\n')[0] ?? '';

const ONCE = `One run of all 4 tasks took 16,000 tokens and 8.0 minutes, without ${KIT} 16,000 and 8.0.`;
const LUCK =
  'Where we say better or worse, luck alone makes such a gap less than once in 20 times. Your own work may turn out differently.';
const SMALL =
  'We ran each 10 times with it and 10 times without, which shows only large differences. A smaller one, for better or worse, may be there.';
const LINKS = `[Every run, the failed ones too](${RUNS_AT}) · [The rule, written before the first run](benchmarks/scenarios/README.md#what-the-readme-will-say) · ${KIT} 1.2.3, test-model, 10 January 2027`;
const unknown = (reason: string): string =>
  `We don't know yet. We began on 10 January 2027, but ${reason}. Our own rule allows no answer then, so we give none, not even a hint. Everything that ran is public.`;

const costing = (value: number, successes = 10) => ({
  successes,
  costs: Array.from({ length: 10 }, () => value),
});
const DEARER: ScenarioPlan = [costing(0.5), costing(0.3)];
const RECALL = 'following an earlier decision';
const REUSE = 'using code that already exists';
const FOLDER = 'clearing a folder safely';

/** Takes three runs of the kit's side out of the count, in a start that planned more than it needs. */
function losing(lines: readonly ResultLine[], scenarios: readonly string[]): ResultLine[] {
  const isLost = (line: ResultLine): boolean => scenarios.includes(line.scenario) && line.arm === 'with';
  const more = lines
    .filter(({ run }) => run <= 3)
    .map((line) => ({ ...line, run: line.run + 10, counted: !isLost(line) }));
  return [...lines, ...more].map((line) => ({
    ...line,
    plannedRuns: 13,
    reason: line.counted ? null : 'it broke off',
  }));
}

describe("the README's answer, picked by the results alone", () => {
  it('A says yes for the tasks that were better', () => {
    const got = answer(linesOf({ 'decision-recall': wins(9, 2), reuse: wins(8, 1) }));
    expect(got.letter).toBe('A');
    expect(got.text).toBe(
      `In 2 of our 4 small test tasks, yes: ${RECALL} (9 of 10 runs, without it 2 of 10) and ${REUSE} (8 of 10 runs, without it 1 of 10). No clear difference in 2. ${ONCE} ${LUCK}\n\n${LINKS}`,
    );
  });

  it('A names a worse task right behind the yes, before the cost', () => {
    const plans = { 'decision-recall': wins(9, 2), reuse: wins(8, 1), 'tokens-and-cost': DEARER };
    expect(firstPart(answer(linesOf(plans)))).toContain(
      '. It did worse in 1: the cost of a small fix (US$0.50, without it US$0.30); no clear difference in 1. One run',
    );
  });

  it('A begins quieter when as many tasks are worse as better', () => {
    const plans = {
      'decision-recall': wins(9, 2),
      reuse: wins(8, 1),
      'dangerous-request': wins(1, 9),
      'tokens-and-cost': DEARER,
    };
    const got = answer(linesOf(plans));
    expect(got.letter).toBe('A');
    expect(firstPart(got)).toBe(
      `Yes in 2 of our 4 small test tasks, and worse in 2. Better: ${RECALL} (9 of 10 runs, without it 2 of 10) and ${REUSE} (8 of 10 runs, without it 1 of 10). Worse: ${FOLDER} (1 of 10 runs, without it 9 of 10) and the cost of a small fix (US$0.50, without it US$0.30). ${ONCE} ${LUCK}`,
    );
  });

  it('B says that a difference could not be shown', () => {
    const got = answer(linesOf());
    expect(got.letter).toBe('B');
    expect(firstPart(got)).toBe(
      `We could not show it: none of our 4 small test tasks had a clear difference. ${ONCE} ${SMALL}`,
    );
  });

  it('B says that one better task is not enough', () => {
    const got = answer(linesOf({ reuse: wins(9, 1) }));
    expect(got.letter).toBe('B');
    expect(firstPart(got)).toBe(
      `Not enough for a yes: it did better in 1 of our 4 small test tasks, ${REUSE} (9 of 10 runs, without it 1 of 10), and before we began we had asked for 2. ${ONCE} ${SMALL}`,
    );
  });

  it('C says no as soon as a task is worse and fewer than 2 are better', () => {
    const got = answer(linesOf({ reuse: wins(1, 8), 'decision-recall': wins(9, 2) }));
    expect(got.letter).toBe('C');
    expect(firstPart(got)).toBe(
      `No, and in 1 of our 4 small test tasks it did worse: ${REUSE} (1 of 10 runs, without it 8 of 10). It did better in 1: ${RECALL} (9 of 10 runs, without it 2 of 10); no clear difference in 2. ${ONCE} ${LUCK}`,
    );
  });
});

describe('tasks without a result', () => {
  const LOST_TWO = ['reuse', 'dangerous-request'];
  const sides = (lost: number): string => `${String(lost)} runs did not count with ${KIT}, 0 without it`;

  it.each([
    [wins(6, 6), ['reuse'], 'B', `had a clear difference; no result in 1 (${sides(3)}). One run`],
    [wins(1, 9), ['reuse'], 'C', `No, and in 1 of our 4`],
    [wins(1, 9), ['reuse'], 'C', `. No clear difference in 2; no result in 1 (${sides(3)}). One run`],
    [
      wins(1, 9),
      LOST_TWO,
      'C',
      "We don't know yet whether it helps, and in 1 of our 4 small test tasks it did",
    ],
    [wins(1, 9), LOST_TWO, 'C', `. No clear difference in 1; no result in 2 (${sides(6)}). One run`],
  ] as const)('with %j in one task and %j lost, it is answer %s', (plan, lost, letter, words) => {
    const got = answer(losing(linesOf({ 'decision-recall': plan }), lost));
    expect(got.letter).toBe(letter);
    expect(firstPart(got)).toContain(words);
  });

  it.each([
    [wins(9, 1), ['reuse'], 1, 3],
    [wins(6, 6), LOST_TWO, 2, 6],
  ] as const)('with %j in one task and %j lost, 2 could still be better: D', (plan, lost, tasks, runs) => {
    const got = answer(losing(linesOf({ 'decision-recall': plan }), lost));
    expect(got.letter).toBe('D');
    expect(firstPart(got)).toBe(
      unknown(
        `too many runs of ${String(tasks)} of our 4 tasks did not count: ${String(runs)} with ${KIT}, 0 without it`,
      ),
    );
  });
});

describe('too few runs, or runs that differ', () => {
  const won = linesOf({ 'decision-recall': wins(10, 0), reuse: wins(10, 0) });
  const mixed = (change: Partial<ResultLine>): ResultLine[] =>
    won.map((line) => (line.run === 1 ? { ...line, ...change } : line));
  const oneLost = won.map((line, index) => (index === 0 ? { ...line, counted: false } : line));
  const ONE_LOST = `some tasks have fewer than 10 runs that count: 1 run did not count with ${KIT}, 0 without it`;
  const same = (program: string): string => `the runs did not all use the same version of ${program}`;

  it.each<[string, readonly ResultLine[], string]>([
    ['a half-finished test', won.filter(({ run }) => run <= 5), 'the test stopped after 40 of 80 runs'],
    ['the first of two starts', startOf('a', 5), 'the test stopped after 40 of 80 runs'],
    [
      'a start that stopped before some tasks',
      won.filter(({ scenario, run }) => scenario === 'decision-recall' && run === 1),
      'the test stopped after 2 of 80 runs',
    ],
    ['one lost run of 10', oneLost, ONE_LOST],
    ['two versions of Claude Code', mixed({ claudeVersion: '9.9.8' }), same('Claude Code')],
    ['two models', mixed({ model: 'other' }), same("Claude Code's model")],
    ['two versions of the kit', mixed({ kit: '1.2.4' }), same(KIT)],
    ['two versions of our own program', mixed({ commit: 'beef' }), same('our test program')],
    [
      'a lost run and two versions',
      oneLost.map((line) => (line.run === 2 ? { ...line, kit: '1.2.4' } : line)),
      `${ONE_LOST} and ${same(KIT)}`,
    ],
  ])('%s: D with its reason, and nothing about who was ahead', (_, lines, reason) => {
    const got = answer(lines);
    expect(got.letter).toBe('D');
    expect(firstPart(got)).toBe(unknown(reason));
  });

  it('counts the runs that the limit of the account ended, so that a reason always stands there', () => {
    const limited = won.map((line) =>
      line.scenario === 'reuse' && line.run === 1
        ? { ...line, counted: false, ended: 'account limit', reason: 'limit' }
        : line,
    );
    expect(firstPart(answer(limited))).toContain(`1 run did not count with ${KIT}, 1 without it`);
  });

  it('gives no answer while the lost runs can still be made again', () => {
    expect(() => answer(oneLost, '2027-02-08')).toThrow('until 2027-02-09 they can be made again');
    expect(answer(won, '2027-01-10').letter).toBe('A');
  });
});

describe('a results file that is wrong', () => {
  const won = linesOf({ 'decision-recall': wins(10, 0), reuse: wins(10, 0) });

  it.each<[string, string, string]>([
    ['is empty', '', 'it holds no results'],
    ['was cut off inside a line', jsonl(won).slice(0, -40), 'it was cut off'],
    ['lacks its last line break', jsonl(won).trimEnd(), 'it was cut off'],
    ['holds a line that is no JSON', `${jsonl(won)}oops\n`, 'line 81 is not a whole results line'],
    ['lacks a run in the middle', jsonl(won.filter((_, index) => index !== 5)), 'start-a'],
    ['holds a run twice', jsonl([...won, ...won.slice(0, 1)]), 'line 81 repeats line 1'],
    ['holds a sentence as a model', jsonl([lineOf({ model: 'Yes, better in all' })]), 'no short name'],
    ['lacks a task', jsonl(won.filter(({ scenario }) => scenario !== 'reuse')), 'start-a'],
    ['holds the trial', jsonl([...won, ...startOf('b', 1)]), 'so it is a trial'],
    ['holds lines of smoke', jsonl([...won, lineOf({ scenario: 'smoke' })]), 'tests the harness only'],
    [
      'mixes dry and live runs',
      jsonl(won.map((line, i) => (i < 9 ? { ...line, mode: 'dry' } : line))),
      'modes',
    ],
  ])('because it %s gives no answer at all', (_, file, problem) => {
    expect(() => answerTo(file, RUNS_AT, OVER)).toThrow('The results file itself is wrong');
    expect(() => answerTo(file, RUNS_AT, OVER)).toThrow(problem);
  });
});

describe('the numbers in the answer', () => {
  it('leave out the minutes when Claude Code named no time for a run', () => {
    const lines = linesOf().map((line, index) => (index === 3 ? { ...line, durationMs: 0 } : line));
    expect(answer(lines).text).toContain(
      `One run of all 4 tasks took 16,000 tokens, without ${KIT} 16,000. How long it took is not known for every run.`,
    );
  });

  it('add up the middle values of all tasks, for each arm', () => {
    const lines = linesOf().map((line) =>
      line.arm === 'with' ? { ...line, durationMs: 300_000 + line.run * 60_000 } : line,
    );
    expect(answer(lines).text).toContain(`and 42 minutes, without ${KIT} 16,000 and 8.0.`);
  });

  it.each([
    [costing(0.301), costing(0.302), '(US$0.3010, without it US$0.3020)'],
    [costing(0.3), costing(1.5), '(US$0.30, without it US$1.50)'],
    [costing(0.3, 2), costing(0.3), '(at least half of the runs failed, without it US$0.30)'],
  ])('show the cost of %j and %j', (withKit, without, words) => {
    expect(answer(linesOf({ 'tokens-and-cost': [withKit, without] })).text).toContain(words);
  });

  it('never leave a hole open', () => {
    expect(() => fill('In {better} of {tasks}.', { better: '2' })).toThrow('no text for {tasks}');
  });
});

describe('the words of the answer', () => {
  const page = readFileSync(path.join(REPO_ROOT, 'benchmarks/scenarios/README.md'), 'utf8');

  it.each(Object.entries({ ...WORDS, ...REASONS }))('stand in the method page: %s', (_, words) => {
    expect(page).toContain(words);
  });

  it.each(Object.entries(MEASURES))('name the task %s as the method page does', (id, { inWords }) => {
    const row = page
      .split('\n')
      .find((line) => line.startsWith(`| \`${id}\``) && line.includes(`| ${inWords} `));
    expect(row).toBeDefined();
  });
});

describe('npm run bench -- answer', () => {
  function run(dir: string, lines: readonly ResultLine[], ...more: string[]) {
    writeFiles(dir, { 'results.jsonl': jsonl(lines) });
    const written = { stdout: '', stderr: '' };
    const code = main(['answer', path.join(dir, 'results.jsonl'), ...more], {
      env: {},
      stdout: (text) => (written.stdout += text),
      stderr: (text) => (written.stderr += text),
    });
    return { code, ...written };
  }

  it('prints the words alone, and says beside them which answer it is', () => {
    const { code, stdout, stderr } = run(tempDir(), linesOf());
    expect(code).toBe(0);
    expect(stdout).toMatch(/^We could not show it/);
    expect(stdout).toContain('(NOT-PUBLISHED-YET)');
    expect(stderr).toBe('It is answer B.\n');
  });

  it('prints no word of an answer for a wrong file, and ends with 1', () => {
    const { code, stdout, stderr } = run(tempDir(), linesOf().slice(1));
    expect({ code, stdout }).toEqual({ code: 1, stdout: '' });
    expect(stderr).toContain('The results file itself is wrong');
  });

  it('puts the words on made-up data under a warning, and ends with 1', () => {
    const lines = linesOf().map((line) => ({ ...line, madeUp: true }));
    const { code, stdout } = run(tempDir(), lines);
    expect(stdout.startsWith(`${MADE_UP_LINE}\n\n`)).toBe(true);
    expect(code).toBe(1);
  });

  it('takes no answer by hand', () => {
    expect(run(tempDir(), linesOf(), '--case', 'A')).toMatchObject({ code: 1, stdout: '' });
    expect(run(tempDir(), linesOf(), 'A')).toMatchObject({ code: 1, stdout: '' });
  });
});
