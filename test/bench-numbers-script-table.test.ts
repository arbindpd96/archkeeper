import { describe, expect, it } from 'vitest';
import { cellOf, tableRows } from '../benchmarks/numbers/script-table.mjs';

const PRINTED = [
  '> kit@1.0.0 context',
  '',
  '| Preset | Always-on tokens | Budget |',
  '| --- | --- | --- |',
  '| small | 1122 | 1500 |',
  '| medium | 1844 |  |',
  '',
  'Warm init: slowest 367 ms.',
  '| another | table |',
  '',
].join('\n');

describe('the table a measuring script prints', () => {
  it.each(['\n', '\r\n'])('is read alone, whatever is printed around it', (lineEnd) => {
    expect(tableRows(PRINTED.replaceAll('\n', lineEnd))).toEqual([
      { Preset: 'small', 'Always-on tokens': '1122', Budget: '1500' },
      { Preset: 'medium', 'Always-on tokens': '1844', Budget: '' },
    ]);
  });

  it('gives the cell that is asked for', () => {
    expect(cellOf(tableRows(PRINTED), ['Preset', 'medium'], 'Always-on tokens')).toBe('1844');
  });

  it.each([
    ['row', 'full', 'Budget'],
    ['column', 'small', 'Tokens'],
    ['number', 'medium', 'Budget'],
  ])('fails on a missing %s rather than give a number with a gap', (_, preset, column) => {
    expect(() => cellOf(tableRows(PRINTED), ['Preset', preset], column)).toThrow(`no "${column}"`);
  });

  it('fails where there is no table', () => {
    expect(() => tableRows('nothing\n')).toThrow('holds no table');
  });
});
