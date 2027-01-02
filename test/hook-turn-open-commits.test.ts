import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { git } from './helpers.js';
import { blockReason, setModified } from './hook-helpers.js';
import { linesOf, project, ran, save, SOURCE, stop } from './hook-turn-helpers.js';

const SILENT = { kind: 'done' };
const ASKED = 'code changed and no test';
const CART = 'src/cart.ts';
const NOT_RUN = 'What I ran: not run, there are no tests.';

/** Commits all that changed, and tells the hook so. */
function commit(dir: string, session = 's1', ...how: string[]): void {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'work', ...how);
  ran(dir, 'git commit -m work', { session_id: session });
}

const expectAsked = (answer: ReturnType<typeof stop>): void => {
  expect(blockReason(answer)).toContain(ASKED);
};

describe('commits that no check followed', () => {
  it('are asked about, however small the change is that is still open', () => {
    const dir = project();
    save(dir, SOURCE, linesOf(300));
    commit(dir);
    save(dir, SOURCE, linesOf(600));
    commit(dir);
    save(dir, CART, 'export const one = 1;\n');
    expectAsked(stop(dir));
  });

  it('are asked about when a small open change beside a small commit makes more than 10 lines', () => {
    const dir = project({ [SOURCE]: linesOf(20), [CART]: '' });
    save(dir, SOURCE, linesOf(26));
    commit(dir);
    save(dir, CART, linesOf(4));
    expect(stop(dir)).toEqual({ kind: 'done' });
    save(dir, CART, linesOf(5));
    expectAsked(stop(dir));
  });

  it('do not count once a check ran on the same work, before or after the commit', () => {
    const before = project();
    ran(before, 'npm test');
    commit(before);
    save(before, CART, 'export const one = 1;\n', -1);
    expect(stop(before)).toEqual(SILENT);
    const after = project();
    commit(after);
    ran(after, 'npm test');
    save(after, CART, 'export const one = 1;\n', -1);
    expect(stop(after)).toEqual(SILENT);
  });

  it('do not count once Claude was asked about them, so a small fix after that needs no question', () => {
    const dir = project();
    expectAsked(stop(dir));
    expect(stop(dir, NOT_RUN, { stop_hook_active: true })).toEqual(SILENT);
    commit(dir);
    save(dir, SOURCE, linesOf(21), -1);
    commit(dir);
    expect(stop(dir)).toEqual(SILENT);
  });

  it('count as one when only the message is amended, and with all that an amended one holds', () => {
    const dir = project({ [SOURCE]: linesOf(20) });
    save(dir, SOURCE, linesOf(21));
    commit(dir);
    commit(dir, 's1', '--amend');
    expect(stop(dir)).toEqual(SILENT);
    save(dir, CART, linesOf(280), 5);
    commit(dir, 's1', '--amend');
    expectAsked(stop(dir));
  });
});

describe('a removed file', () => {
  it('is new work after the question, also once it is committed', () => {
    const dir = project();
    expectAsked(stop(dir));
    rmSync(path.join(dir, CART));
    setModified(dir, 'src', 60_000);
    commit(dir);
    expectAsked(stop(dir));
  });

  it('is asked about when a commit holds nothing else', () => {
    const dir = project({ 'src/old.ts': linesOf(30) });
    save(dir, SOURCE, 'export {};\n');
    commit(dir);
    ran(dir, 'npm test', { session_id: 's1' });
    rmSync(path.join(dir, 'src/old.ts'));
    setModified(dir, 'src', 60_000);
    commit(dir);
    expectAsked(stop(dir));
  });

  it('brings the question, but makes no claim false, when a check ran after the last save of the rest', () => {
    const dir = project();
    rmSync(path.join(dir, CART));
    ran(dir, 'npm test');
    setModified(dir, 'src', 60_000);
    commit(dir);
    expectAsked(stop(dir, 'All tests pass.'));
  });
});

describe('a time that cannot be right', () => {
  const NOW = Date.UTC(2027, 0, 2, 12);
  const MINUTE = 60_000;
  const clock = (time: number): void => {
    vi.useFakeTimers({ toFake: ['Date'], now: time });
  };
  const work = (dir: string, lines: number): void => {
    save(dir, SOURCE, linesOf(lines), 0);
    save(dir, CART, linesOf(lines), 0);
  };

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ['a question', (dir: string) => stop(dir)],
    ['a check', (dir: string) => ran(dir, 'npm test')],
  ])('does not let %s from before the clock went back hold for new work', (_name, before) => {
    clock(NOW + 60 * MINUTE);
    const dir = project();
    before(dir);
    clock(NOW);
    work(dir, 300);
    expectAsked(stop(dir));
  });

  it('asks nothing about a commit from before the clock went back, at any stop', () => {
    clock(NOW + 60 * MINUTE);
    const dir = project();
    commit(dir);
    ran(dir, 'npm test');
    for (const minute of [0, 2]) {
      clock(NOW + minute * MINUTE);
      ran(dir, 'npm test');
      clock(NOW + (minute + 1) * MINUTE);
      expect(stop(dir)).toEqual(SILENT);
    }
  });

  it.each(['"soon"', '1e999'])('does not let a question at %s hold for new work', (time) => {
    clock(NOW);
    const dir = project();
    expectAsked(stop(dir));
    const file = path.join(dir, BRAND.stateDir, 'local/proof-stop');
    const other = `"askedAt":[{"session":"other","about":"x","time":${time}},`;
    writeFileSync(file, readFileSync(file, 'utf8').replace('"askedAt":[', other));
    clock(NOW + MINUTE);
    ran(dir, 'npm test');
    clock(NOW + 2 * MINUTE);
    save(dir, SOURCE, linesOf(300), 0);
    expectAsked(stop(dir));
  });
});

describe('two sessions in one folder', () => {
  it('asks the one about its commits, though the other was asked about its own file', () => {
    const dir = project();
    commit(dir, 's1');
    save(dir, CART, linesOf(20));
    expectAsked(stop(dir, 'Done.', { session_id: 's2' }));
    expectAsked(stop(dir, 'Done.', { session_id: 's1' }));
  });

  it('asks nobody about work that was open when the other was asked', () => {
    const dir = project();
    expectAsked(stop(dir, 'Done.', { session_id: 's2' }));
    commit(dir, 's1');
    expect(stop(dir, 'Done.', { session_id: 's1' })).toEqual(SILENT);
  });
});
