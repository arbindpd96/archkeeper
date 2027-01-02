import { describe, expect, it } from 'vitest';
import { lightnessRows, staleNumber } from '../scripts/readme-numbers.mjs';
import { tempDir, writeFiles } from './helpers.js';

function readmeWith(row: string): string {
  const root = tempDir();
  const table = ['|  | Now | Limit |', '| --- | --- | --- |', row].join('\n');
  writeFiles(root, { 'README.md': `# Kit\n\n## Lightness\n\n${table}\n\n## Next\n\n| a | 1 | 2 |\n` });
  return root;
}

describe('a README’s Lightness table (#48)', () => {
  it('reads only its own section', () => {
    expect([...lightnessRows(readmeWith('| Size | about 1,100 tokens | 1,500 tokens |'))]).toEqual([
      ['Size', { now: 1100, limit: 1500 }],
    ]);
  });

  it.each([1048, 1100, 1157])('accepts a number within 5%% of the measured %i', (measured) => {
    expect(staleNumber(readmeWith('| Size | about 1,100 | 1,500 |'), 'Size', measured)).toEqual([]);
  });

  it.each([1000, 1200])('calls a number out of date when %i was measured', (measured) => {
    const [problem] = staleNumber(readmeWith('| Size | about 1,100 | 1,500 |'), 'Size', measured);
    expect(problem).toContain(`says 1100 for Size, but it is ${String(measured)}`);
  });
});
