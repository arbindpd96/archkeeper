import { describe, expect, it } from 'vitest';
import { lineAt, lineLookup, linesAt } from '../src/core/token-places.js';

const TEXTS = ['', 'one line', '\n', '\n\n', 'a\nb', 'a\n\nbc\n', '\na\n\n\nb\nc'];

describe('the line an offset is on', () => {
  it.each(TEXTS)('is the same from every helper, from offset 0 to past the end of %j', (text) => {
    const offsets = Array.from({ length: text.length + 2 }, (_, offset) => offset);
    const breaksBefore = offsets.map((offset) => text.slice(0, offset).split('\n').length);
    expect(linesAt(text, offsets)).toEqual(breaksBefore);
    expect(offsets.map((offset) => lineAt(text, offset))).toEqual(breaksBefore);
    expect(offsets.map(lineLookup(text))).toEqual(breaksBefore);
  });

  it('counts a line break as the end of its own line', () => {
    expect([0, 1, 2].map((offset) => lineAt('a\nb', offset))).toEqual([1, 1, 2]);
  });

  it('comes from one lookup in any order', () => {
    const lineOf = lineLookup('a\nb\nc');
    expect([4, 0, 2, 4].map(lineOf)).toEqual([3, 1, 2, 3]);
  });
});
