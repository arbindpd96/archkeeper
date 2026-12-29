import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { lightnessRows, staleNumber } from '../scripts/readme-numbers.mjs';
import { REPO_ROOT, tempDir, writeFiles } from './helpers.js';

interface Budgets {
  readonly tarball: { readonly maxBytes: number };
  readonly runtimeDependencies: { readonly max: number };
  readonly alwaysOnContext: { readonly small: number; readonly medium: number; readonly full: number };
}

function readmeWith(row: string): string {
  const root = tempDir();
  const table = ['|  | Now | Limit |', '| --- | --- | --- |', row].join('\n');
  writeFiles(root, { 'README.md': `# Kit\n\n## Lightness\n\n${table}\n\n## Next\n\n| a | 1 | 2 |\n` });
  return root;
}

describe('the README’s Lightness table (#48)', () => {
  const budgets = JSON.parse(readFileSync(path.join(REPO_ROOT, 'budgets.json'), 'utf8')) as Budgets;
  const { small, medium, full } = budgets.alwaysOnContext;

  it('has a row for each number the scripts measure, with the limit in budgets.json', () => {
    const limits = [...lightnessRows(REPO_ROOT)].map(([label, row]) => [label, row.limit]);
    expect(limits).toEqual([
      ['npm package', budgets.tarball.maxBytes / 1000],
      ['Runtime dependencies', budgets.runtimeDependencies.max],
      ['Loaded into every session, `small`', small],
      ['Loaded into every session, `medium`', medium],
      ['Loaded into every session, `full`', full],
    ]);
  });

  it('agrees with the limits in the presets table', () => {
    const readme = readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8');
    const row = readme.split('\n').find((line) => line.startsWith('| Loaded into every session, at most'));
    const cells = row
      ?.split('|')
      .slice(2, -1)
      .map((cell) => cell.trim());
    expect(cells).toEqual([small, medium, full].map((limit) => `${String(limit / 1000)}k tokens`));
  });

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
