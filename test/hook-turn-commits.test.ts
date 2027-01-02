import { describe, expect, it } from 'vitest';
import { blockReason } from './hook-helpers.js';
import { linesOf, project, ran, save, SOURCE, stop } from './hook-turn-helpers.js';
import { git } from './helpers.js';

const SILENT = { kind: 'done' };
const ASKED = 'code changed and no test';

/** Commits these paths, and tells the hook so. */
function commit(dir: string, ...paths: string[]): void {
  git(dir, 'add', '-A', '--', ...paths);
  git(dir, 'commit', '-q', '-m', 'work');
  ran(dir, 'git commit -m work');
}

/** A project whose one change, saved a minute ago, adds so many lines. */
function changedBy(lines: number): string {
  const dir = project({ [SOURCE]: linesOf(20) });
  save(dir, SOURCE, linesOf(20 + lines));
  return dir;
}

describe('work that Claude was asked about', () => {
  it.each([
    ['in a file git knows', SOURCE],
    ['in a new folder', 'src/shop/a.ts'],
  ])('is not asked about again once it is committed: %s', (_name, file) => {
    const dir = project();
    save(dir, file, linesOf(20));
    expect(blockReason(stop(dir))).toContain(ASKED);
    commit(dir, '.');
    expect(git(dir, 'status', '--short')).toBe('');
    expect(stop(dir)).toEqual(SILENT);
  });

  it('is not asked about again when only a part of it is committed', () => {
    const dir = project();
    save(dir, 'src/cart.ts', linesOf(20));
    expect(blockReason(stop(dir))).toContain(ASKED);
    commit(dir, SOURCE);
    expect(stop(dir)).toEqual(SILENT);
  });

  it('is not asked about again after a claim that was sent back', () => {
    const dir = project();
    expect(blockReason(stop(dir, 'Everything works.'))).toContain('you wrote');
    commit(dir, '.');
    expect(stop(dir, 'I ran nothing yet.')).toEqual(SILENT);
  });

  it('is new work once a file was saved again and committed', () => {
    const dir = project();
    expect(blockReason(stop(dir))).toContain(ASKED);
    save(dir, SOURCE, linesOf(20, 'b'), -1);
    commit(dir, '.');
    expect(blockReason(stop(dir))).toContain(ASKED);
  });

  it('still gets an answer to a false claim once it is committed', () => {
    const dir = project();
    expect(blockReason(stop(dir))).toContain(ASKED);
    commit(dir, '.');
    expect(blockReason(stop(dir, 'Everything works.'))).toContain('you wrote');
  });
});

describe('a small change that is committed', () => {
  it('gets no question up to 10 lines in one file, and one from 11', () => {
    const small = changedBy(10);
    commit(small, '.');
    expect(stop(small)).toEqual(SILENT);
    const larger = changedBy(11);
    commit(larger, '.');
    expect(blockReason(stop(larger))).toContain(ASKED);
  });

  it('gets no question beside a page, which is no work', () => {
    const dir = changedBy(1);
    save(dir, 'README.md', linesOf(30));
    commit(dir, '.');
    expect(stop(dir)).toEqual(SILENT);
  });

  it('still gets an answer to a false claim', () => {
    const dir = changedBy(1);
    commit(dir, '.');
    expect(blockReason(stop(dir, 'Everything works.'))).toContain('you wrote');
  });

  it('gets a question in two files, or as the second commit since the last check', () => {
    const both = changedBy(1);
    save(both, 'src/cart.ts', 'export const cart = 1;\n');
    commit(both, '.');
    expect(blockReason(stop(both))).toContain(ASKED);
    const twice = changedBy(1);
    commit(twice, '.');
    save(twice, SOURCE, linesOf(22));
    commit(twice, '.');
    expect(blockReason(stop(twice))).toContain(ASKED);
  });
});
