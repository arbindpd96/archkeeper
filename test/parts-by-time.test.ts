import { spawnSync } from 'node:child_process';
import { globSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { timesIn } from '../scripts/test-times.mjs';
import { REPO_ROOT } from './helpers.js';
import { FILE_TIMES, inParts, slowestFirst, timesOn } from './parts-by-time.js';

const FILES = globSync('test/**/*.test.ts', { cwd: REPO_ROOT }).map((file) => file.replaceAll(path.sep, '/'));
const SYSTEMS = ['linux', 'darwin', 'win32'];
const TIMES = { rest: 1, files: { 'a.test.ts': 9, 'b.test.ts': 5, 'c.test.ts': 4 } };

/** The test files that vitest itself would run for one part. */
function listed(part: string): string[] {
  const vitest = path.join(REPO_ROOT, 'node_modules/vitest/vitest.mjs');
  const args = [vitest, 'list', '--filesOnly', '--json', `--shard=${part}`];
  const { stdout } = spawnSync(process.execPath, args, { cwd: REPO_ROOT, encoding: 'utf8' });
  const found = JSON.parse(stdout.slice(stdout.indexOf('['))) as { file: string }[];
  return found.map(({ file }) => path.relative(REPO_ROOT, file).replaceAll(path.sep, '/'));
}

describe('the parts of the tests', () => {
  it.each(SYSTEMS)('hold each test file exactly once on %s, in any number of parts', (system) => {
    expect(FILES.length).toBeGreaterThan(400);
    for (let count = 1; count <= 6; count += 1) {
      const parts = inParts(FILES, count, timesOn(system));
      expect(parts).toHaveLength(count);
      expect(parts.flat().toSorted()).toEqual(FILES.toSorted());
    }
  });

  it('are the same in whatever order the files are found', () => {
    const times = timesOn('linux');
    expect(inParts(FILES.toReversed(), 3, times)).toEqual(inParts(FILES, 3, times));
  });

  it('take about the same time, with the slowest file first', () => {
    const files = ['new.test.ts', 'c.test.ts', 'b.test.ts', 'a.test.ts'];
    expect(slowestFirst(files, TIMES)).toEqual(['a.test.ts', 'b.test.ts', 'c.test.ts', 'new.test.ts']);
    expect(inParts(files, 2, TIMES)).toEqual([
      ['a.test.ts', 'new.test.ts'],
      ['b.test.ts', 'c.test.ts'],
    ]);
  });

  it('are what vitest runs for --shard', () => {
    const parts = ['1/2', '2/2'].map(listed);
    expect(parts.map((part) => part.toSorted())).toEqual(
      inParts(FILES, 2, timesOn(process.platform)).map((part) => part.toSorted()),
    );
  });
});

describe('the measured times', () => {
  it('are there for each system that CI tests on, and Linux counts for any other', () => {
    expect(Object.keys(FILE_TIMES).toSorted()).toEqual(SYSTEMS.toSorted());
    expect(timesOn('freebsd')).toBe(timesOn('linux'));
  });

  it('come from what vitest prints in a log, as an average where several logs hold a file', () => {
    const row = (file: string, ms: number): string =>
      `2027-01-02T07:48:48.6Z  \u001b[32m✓\u001b[39m test/${file} \u001b[2m(\u001b[22m2 tests\u001b[2m | 1 skipped)\u001b[22m\u001b[33m ${String(ms)}\u001b[2mms\u001b[22m`;
    const logs = [
      [row('slow.test.ts', 9700), row('quick.test.ts', 700)].join('\n'),
      `npm ci\n${row('slow.test.ts', 11_700)}`,
    ];
    expect(timesIn(logs)).toEqual({ rest: 1, files: { 'test/slow.test.ts': 11 } });
  });
});
