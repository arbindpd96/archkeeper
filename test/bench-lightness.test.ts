import { describe, expect, it } from 'vitest';
import { lightnessTable, tableRows } from '../benchmarks/lightness-table.mjs';

const CONTEXT = [
  '| Preset | Always-on tokens | Budget | Largest on |',
  '| --- | --- | --- | --- |',
  '| small | 1122 | 1500 | mixed |',
  '| medium | 1844 | 3000 | mixed |',
  '',
  'Warm init: slowest 367 ms of 8 runs (budget 2000 ms).',
  '',
].join('\n');
const PACKAGE = [
  '| Item | Size | Budget |',
  '| --- | --- | --- |',
  '| Tarball | 297.3 kB | 300.0 kB |',
  '| Unpacked | 1180.5 kB |  |',
  '| Runtime dependencies | 0 | 0 |',
  '',
].join('\n');

describe('the Lightness table', () => {
  it('copies every number from the two scripts’ own tables', () => {
    expect(lightnessTable(CONTEXT, PACKAGE)).toBe(
      [
        '| What | Measured | Budget |',
        '| --- | --- | --- |',
        '| npm package | 297.3 kB | 300.0 kB |',
        '| Runtime dependencies | 0 | 0 |',
        '| Always-on context, small preset | 1122 tokens | 1500 tokens |',
        '| Always-on context, medium preset | 1844 tokens | 3000 tokens |',
      ].join('\n'),
    );
  });

  it('reads only the table, whatever is printed around it', () => {
    expect(tableRows(`> kit@1.0.0 context\r\n\r\n${CONTEXT.replaceAll('\n', '\r\n')}`)).toHaveLength(2);
  });

  it.each([
    ['no table', 'nothing\n', PACKAGE, 'holds no table'],
    ['no presets', CONTEXT.split('\n').slice(0, 2).join('\n'), PACKAGE, 'has no preset'],
    ['a renamed column', CONTEXT.replace('Always-on tokens', 'Tokens'), PACKAGE, 'no "Always-on tokens"'],
    ['a missing row', CONTEXT, PACKAGE.replace('Tarball', 'Archive'), 'no "Tarball" row'],
    ['a missing budget', CONTEXT, PACKAGE.replace('300.0 kB', ''), 'no "Budget"'],
  ])('fails on %s rather than print a table with a gap', (_, context, sizes, message) => {
    expect(() => lightnessTable(context, sizes)).toThrow(message);
  });
});
