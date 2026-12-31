import { describe, expect, it } from 'vitest';
import { lightnessTable, tableRows } from '../benchmarks/lightness-table.mjs';
import { lightnessRows } from '../scripts/readme-numbers.mjs';
import { tempDir, writeFiles } from './helpers.js';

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
    const [table] = lightnessTable(CONTEXT, PACKAGE).split('\n\n');
    expect(table).toBe(
      [
        '| | Now | Limit |',
        '| --- | --- | --- |',
        '| npm package | about 297 kB | 300 kB |',
        '| Runtime dependencies | 0 | 0 |',
        '| Loaded into every session, `small` | about 1,122 tokens | 1,500 tokens |',
        '| Loaded into every session, `medium` | about 1,844 tokens | 3,000 tokens |',
      ].join('\n'),
    );
  });

  it('is a table that the README check reads, with the numbers it compares', () => {
    const root = tempDir();
    writeFiles(root, { 'README.md': `# Kit\n\n## Lightness\n\n${lightnessTable(CONTEXT, PACKAGE)}\n` });
    expect([...lightnessRows(root)]).toEqual([
      ['npm package', { now: 297, limit: 300 }],
      ['Runtime dependencies', { now: 0, limit: 0 }],
      ['Loaded into every session, `small`', { now: 1122, limit: 1500 }],
      ['Loaded into every session, `medium`', { now: 1844, limit: 3000 }],
    ]);
  });

  it('says that the tokens are an estimate, with session-start at its cap, and calls nothing measured', () => {
    const [table, note] = lightnessTable(CONTEXT, PACKAGE).split('\n\n');
    expect(note).toContain('an estimate, not a measurement: characters divided by 4');
    expect(note).toContain('session-start text counted at its cap');
    expect(table).not.toMatch(/measured/i);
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
