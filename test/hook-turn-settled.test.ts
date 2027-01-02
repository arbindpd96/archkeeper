import { afterEach, describe, expect, it, vi } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { git, writeFiles } from './helpers.js';
import { blockReason, messageOf } from './hook-helpers.js';
import { failed, linesOf, project, ran, save, SOURCE, stop } from './hook-turn-helpers.js';

const SILENT = { kind: 'done' };
const GOODBYE = 'You are welcome. See you tomorrow!';
const FAILED = 'the last test run with a clear result failed';
const QUESTION = 'code changed and no test';
const NOT_RUN = 'What I ran: not run. This project has no test.';
const LINE = `${BRAND.displayName}: the last test run failed, and none has passed since.`;
const NEXT_DAY = { session_id: 's2' };

const asked = (dir: string, message = GOODBYE, extra = {}): string | undefined =>
  blockReason(stop(dir, message, extra));

/** Lets the clock go on, so that what comes next comes after what was. */
function later(): void {
  vi.setSystemTime(Date.now() + 60_000);
}

/** A project whose test fails and Claude named it, or the person got the line for it. */
function known(way: 'named' | 'line' = 'named'): string {
  vi.useFakeTimers({ toFake: ['Date'] });
  const dir = project();
  failed(dir, 'npm test');
  const messages = way === 'named' ? ['One test still fails.'] : ['Changed.', 'Changed.'];
  const lines = messages.map((message) => messageOf(stop(dir, message)));
  expect(lines.at(-1)).toBe(way === 'named' ? undefined : LINE);
  later();
  return dir;
}

function commitAll(dir: string): void {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'work');
  ran(dir, 'git commit -m work');
}

afterEach(() => vi.useRealTimers());

describe('a failure that the person knows of is settled', () => {
  it.each(['named', 'line'] as const)('in plain talk: %s', (way) => {
    const dir = known(way);
    const talk = [GOODBYE, 'It is in src/total.ts. Shall I go on?', 'Done.', 'Done for today then. Goodbye!'];
    for (const message of talk) {
      expect(stop(dir, message)).toEqual(SILENT);
    }
  });

  it('after a changed file and a new run that fails in the same way', () => {
    const dir = known();
    for (const count of [40, 60]) {
      save(dir, SOURCE, linesOf(count), 0);
      later();
      failed(dir, 'npm test');
      expect(stop(dir)).toEqual(SILENT);
    }
  });

  it('after each commit', () => {
    const dir = known();
    commitAll(dir);
    expect(stop(dir, 'Committed.')).toEqual(SILENT);
    save(dir, 'src/cart.ts', linesOf(30), 0);
    later();
    failed(dir, 'npm test');
    commitAll(dir);
    expect(stop(dir, 'Committed.')).toEqual(SILENT);
  });

  it('when Claude named it before anything changed', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const dir = project();
    commitAll(dir);
    ran(dir, 'npm test');
    later();
    save(dir, SOURCE, linesOf(30), 0);
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '-m', 'by the person');
    later();
    failed(dir, 'npm test', undefined, NEXT_DAY);
    expect(stop(dir, 'One test fails.', NEXT_DAY)).toEqual(SILENT);
    save(dir, SOURCE, linesOf(60), 0);
    later();
    failed(dir, 'npm test', undefined, NEXT_DAY);
    expect(stop(dir, 'The heading is new.', NEXT_DAY)).toEqual(SILENT);
  });
});

describe('a settled failure comes up again', () => {
  it('when it fails in another way', () => {
    const dir = known();
    failed(dir, 'npm test', 'TypeError: total is not a function');
    expect(asked(dir)).toContain(FAILED);
  });

  it('after a run that passed', () => {
    const dir = known();
    ran(dir, 'npm test');
    later();
    failed(dir, 'npm test');
    expect(asked(dir)).toContain(FAILED);
  });

  it('at each claim that the tests pass, and not at one about another check', () => {
    const dir = known();
    ran(dir, 'npm run lint');
    expect(stop(dir, 'Lint is clean.')).toEqual(SILENT);
    expect(asked(dir, 'All tests pass.')).toContain(FAILED);
    expect(asked(dir, 'All tests pass.')).toContain('you wrote that the tests pass');
    expect(asked(dir, GOODBYE)).toBeUndefined();
  });

  /** A settled failure, and then a small edit in a new file that no run followed. */
  function mendedWithoutRun(): string {
    const dir = known();
    commitAll(dir);
    edit(dir, 3);
    return dir;
  }

  function edit(dir: string, lines: number): void {
    save(dir, SOURCE, linesOf(20 + lines), 0);
    later();
  }

  it('once when Claude changes a little and does not run the check again', () => {
    const dir = mendedWithoutRun();
    expect(asked(dir, 'add() counts up now.')).toContain(FAILED);
    expect(stop(dir, 'The cart test still fails.', { stop_hook_active: true })).toEqual(SILENT);
    edit(dir, 4);
    expect(stop(dir, 'The heading is new.')).toEqual(SILENT);
  });

  it('not when a run of its kind followed, also one whose result a pipe hid', () => {
    for (const command of ['npm test', 'npm test | tail']) {
      const dir = mendedWithoutRun();
      if (command === 'npm test') failed(dir, command);
      else ran(dir, command);
      expect(stop(dir, 'The heading is done.')).toEqual(SILENT);
      vi.useRealTimers();
    }
  });

  it('when Claude writes that it is mended after one more run that failed', () => {
    for (const claim of ['Fixed: add() counts up now.', 'The cart works now.']) {
      const dir = mendedWithoutRun();
      failed(dir, 'npm test');
      expect(asked(dir, claim)).toContain(FAILED);
      expect(stop(dir, 'The cart test still fails.', { stop_hook_active: true })).toEqual(SILENT);
      vi.useRealTimers();
    }
    const hidden = mendedWithoutRun();
    ran(hidden, 'npm test | tail');
    expect(stop(hidden, 'Fixed: add() counts up now.')).toEqual(SILENT);
  });

  it('each time Claude then writes that it is mended or done', () => {
    const quiet = mendedWithoutRun();
    expect(asked(quiet, 'The heading is new.')).toContain(FAILED);
    expect(asked(quiet, 'All done.')).toContain(FAILED);
    vi.useRealTimers();
    const dir = mendedWithoutRun();
    expect(asked(dir, 'Fixed: add() counts up now.')).toContain(FAILED);
    expect(stop(dir, 'Fixed: add() counts up now.')).toEqual(SILENT);
    failed(dir, 'npm test');
    commitAll(dir);
    edit(dir, 4);
    expect(asked(dir, 'The cart works now.')).toContain(FAILED);
  });

  it('never beside the question about new work, which asks for a run too', () => {
    const dir = known();
    edit(dir, 200);
    expect(asked(dir, 'Fixed: add() counts up now.')).toContain(QUESTION);
    expect(stop(dir, 'Changed.')).toEqual(SILENT);
  });

  it('once in a new session that ran the check, as the line for the person alone', () => {
    const dir = known();
    failed(dir, 'npm test', undefined, NEXT_DAY);
    expect(stop(dir, GOODBYE, NEXT_DAY)).toEqual({ kind: 'done', output: { systemMessage: LINE } });
    expect(stop(dir, GOODBYE, NEXT_DAY)).toEqual(SILENT);
    expect(asked(dir, 'All tests pass.', NEXT_DAY)).toContain(FAILED);
  });
});

describe('a failure is not settled', () => {
  it('while nobody was told', () => {
    const dir = project();
    failed(dir, 'npm test');
    stop(dir, 'I did not run the build.');
    expect(asked(dir)).toContain(FAILED);
  });

  it('when Claude named only that another check fails', () => {
    const dir = project();
    failed(dir, 'npm test');
    failed(dir, 'npm run lint', 'no-undef');
    expect(stop(dir, 'Lint still fails.')).toEqual(SILENT);
    expect(asked(dir)).toContain(FAILED);
  });

  it('and leaves the question about a file that changed since', () => {
    const dir = known();
    save(dir, SOURCE, linesOf(40), 0);
    later();
    expect(asked(dir)).toContain(QUESTION);
  });
});

describe('a project that names no check', () => {
  /** Plays a new file in a project whose files are these, after Claude said "not run" once. */
  function afterNotRun(files: Record<string, string>): string {
    vi.useFakeTimers({ toFake: ['Date'] });
    const dir = project(files);
    expect(asked(dir)).toContain(QUESTION);
    expect(stop(dir, NOT_RUN, { stop_hook_active: true })).toEqual(SILENT);
    later();
    save(dir, 'src/new.ts', linesOf(40), 0);
    later();
    return dir;
  }

  it.each([
    ['no such file', {}],
    [
      'other commands',
      { 'AGENTS.md': 'Start it with `node main.js`.\n', 'package.json': '{"scripts":{"start":"x"}}' },
    ],
    ['a package.json that is no JSON', { 'package.json': '{' }],
    ['a command too long to be meant', { 'AGENTS.md': `\`npm test ${'a '.repeat(100)}\`\n` }],
  ])('is asked once: %s', (_name, files) => {
    const dir = afterNotRun(files);
    expect(stop(dir)).toEqual(SILENT);
    expect(stop(dir, GOODBYE, NEXT_DAY)).toEqual(SILENT);
    expect(asked(dir, 'All tests pass.')).toContain('you wrote that the tests pass');
  });

  it.each([
    ['AGENTS.md', { 'AGENTS.md': '| `npm test` | Tests |\n' }],
    ['CLAUDE.md', { 'CLAUDE.md': 'Run `uv run pytest` first.\n' }],
    ['package.json', { 'package.json': '{"scripts":{"test":"vitest"}}' }],
  ])('is not one with a check in %s', (_name, files) => {
    expect(asked(afterNotRun(files))).toContain(QUESTION);
  });

  it('is one no more once a check ran, or its files name one', () => {
    const dir = afterNotRun({});
    writeFiles(dir, { 'AGENTS.md': 'Run `npm test`.\n' });
    expect(asked(dir)).toContain(QUESTION);
    const other = afterNotRun({});
    ran(other, 'npm test');
    later();
    save(other, 'src/more.ts', linesOf(40), 0);
    later();
    expect(asked(other)).toContain(QUESTION);
  });

  it('is one no more once Claude adds tests', () => {
    const dir = afterNotRun({});
    save(dir, 'src/test_total.py', 'def test_total(): ...\n', 0);
    later();
    expect(asked(dir)).toContain(QUESTION);
  });
});
