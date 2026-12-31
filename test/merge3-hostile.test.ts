import { describe, expect, it } from 'vitest';
import { mergeOwnedText } from '../src/core/merge3/merge-text.js';
import { written } from './merge3-helpers.js';
import { processorTime } from './time-limit.js';

const LINES = 100_000;
const MEGABYTE = 1_000_000;
// Far above the measured times, which are under half a second, so a busy CI machine passes and a hang does not.
const LIMIT_MS = 10_000;

const numbered = (count: number, word: string): string[] =>
  Array.from({ length: count }, (_, index) => `${word} ${String(index)}`);
const text = (lines: readonly string[]): string => `${lines.join('\n')}\n`;
const merged = (base: string, yours: string, kit: string) => written(mergeOwnedText({ base, yours, kit }));

function timed<T>(run: () => T): T {
  const start = processorTime();
  const result = run();
  expect(processorTime() - start).toBeLessThan(LIMIT_MS);
  return result;
}

describe('3-way merge on hostile input', () => {
  it('merges an edit on every tenth line of 100,000', () => {
    const base = numbered(LINES, 'line');
    const yours = base.map((line, index) => (index % 10 === 0 ? `${line} mine` : line));
    const kit = base.map((line, index) => (index % 10 === 5 ? `${line} kit` : line));
    const both = yours.map((line, index) => (index % 10 === 5 ? (kit[index] ?? '') : line));
    const outcome = timed(() => merged(text(base), text(yours), text(kit)));
    expect(outcome).toEqual({ kind: 'clean', text: text(both) });
  });

  it('writes one conflict for 100,000 lines that share nothing', () => {
    const [base, yours, kit] = ['base', 'yours', 'kit'].map((word) => text(numbered(LINES, word)));
    const outcome = timed(() => merged(base ?? '', yours ?? '', kit ?? ''));
    expect(outcome).toMatchObject({ kind: 'conflict', conflicts: 1 });
  });

  it('writes a conflict on every other line of 100,000', () => {
    const base = numbered(LINES, 'line');
    const changed = (word: string): string =>
      text(base.map((line, index) => (index % 2 === 0 ? `${line} ${word}` : line)));
    const outcome = timed(() => merged(text(base), changed('mine'), changed('kit')));
    expect(outcome).toMatchObject({ kind: 'conflict', conflicts: LINES / 2 });
  });

  it('does not compare 100,000 lines of three repeating words pair by pair', () => {
    const cycle = (words: readonly string[]): string =>
      text(Array.from({ length: LINES }, (_, index) => words[(index * 7 + (index >> 3)) % 3] ?? ''));
    const outcome = timed(() =>
      merged(cycle(['a', 'b', 'c']), cycle(['b', 'c', 'a']), cycle(['c', 'b', 'a'])),
    );
    expect(outcome).toEqual({ kind: 'cannot-merge', reason: 'too-complex' });
  });

  it('counts the repeated lines of the kit side too', () => {
    const base = text(['top', ...numbered(3000, 'x').map(() => 'same')]);
    const kit = text(['kit', ...numbered(3000, 'x').map(() => 'same')]);
    const outcome = merged(base, `${base}mine\n`, kit);
    expect(outcome).toEqual({ kind: 'cannot-merge', reason: 'too-complex' });
  });

  it('merges a long file with 1,500 blank lines, which is under the limit', () => {
    const base = numbered(3000, 'line').map((line, index) => (index % 2 === 0 ? '' : line));
    const outcome = timed(() => merged(text(base), text(['mine', ...base]), text([...base, 'kit'])));
    expect(outcome).toEqual({ kind: 'clean', text: text(['mine', ...base, 'kit']) });
  });

  it('merges one line of a megabyte', () => {
    const long = 'x'.repeat(MEGABYTE);
    const outcome = timed(() => merged(`${long}\nb\nc\n`, `${long}y\nb\nc\n`, `${long}\nb\nkit\n`));
    expect(outcome).toEqual({ kind: 'clean', text: `${long}y\nb\nkit\n` });
  });

  it.each([
    { name: 'line feeds', fill: '\n' },
    { name: 'carriage returns', fill: '\r' },
    { name: 'marker characters', fill: '<' },
    { name: 'blanks', fill: ' ' },
  ])('answers a megabyte of $name without a hang', ({ fill }) => {
    const long = fill.repeat(MEGABYTE);
    const outcome = timed(() => merged(`${long}b\n`, `mine\n${long}b\n`, `${long}kit\n`));
    expect(['clean', 'conflict', 'cannot-merge']).toContain(outcome.kind);
  });
});
