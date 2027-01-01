import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { toLf } from '../src/core/text.js';
import { fixtureCopy, runCliProcess, SCRIPT_TIMEOUT_MS, tempDir, withEnv } from './helpers.js';
import { jsonRuns } from './scripts-view-runs.js';

const STORED = path.join(import.meta.dirname, '__snapshots__/scripts-view/0.3.2.txt');
/** The only sentences of a report that changed since 0.3.2, each because it names a renamed command. */
const RENAMED: readonly (readonly [before: string, after: string])[] = [
  [
    'is outside the project, so doctor did not check it.',
    'is outside the project, so check did not check it.',
  ],
  ['guides one small change; init --guided adds it.', 'guides one small change; setup --guided adds it.'],
];
/** What a script runs one after the other in one project, with the exit code of each. */
const LINES: readonly (readonly [line: string, code: number])[] = [
  ['', 0],
  ['check', 0],
  ['setup', 1],
  ['setup --dry-run', 0],
  ['setup --yes', 0],
  ['parts', 0],
  ['parts off proof --yes', 0],
  ['update --check', 0],
  ['design check', 1],
  ['remove --yes', 0],
];

describe('what a script sees', () => {
  it('is the --json output of 0.3.2, but for the sentences that name a renamed command', async () => {
    const stored = toLf(readFileSync(STORED, 'utf8'));
    for (const [before] of RENAMED) expect(stored).toContain(before);
    const expected = RENAMED.reduce((text, [before, after]) => text.replaceAll(before, after), stored);
    expect(await jsonRuns()).toBe(expected);
  });

  it.each([{ CI: '1' }, { NO_COLOR: '1' }, { TERM: 'dumb' }])(
    'is plain text without a question, with %j',
    (set) => {
      const { dir } = fixtureCopy('ts-app');
      const home = tempDir();
      const env = withEnv({ ...set, HOME: home, USERPROFILE: home });
      for (const [line, code] of LINES) {
        const args = line === '' ? [] : line.split(' ');
        const { status, stdout, stderr } = runCliProcess(args, { cwd: dir, env });
        expect([line, status]).toEqual([line, code]);
        for (const sign of ['\u001b', '\r', '(y/N)']) expect(`${stdout}${stderr}`).not.toContain(sign);
        if (line === '') expect(stdout).toMatch(/^Usage: /u);
      }
    },
    SCRIPT_TIMEOUT_MS,
  );
});
