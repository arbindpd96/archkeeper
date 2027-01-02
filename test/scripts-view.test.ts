import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { toLf } from '../src/core/text.js';
import { fixtureCopy, runCliProcess, SCRIPT_TIMEOUT_MS, tempDir, withEnv } from './helpers.js';
import { jsonRuns } from './scripts-view-runs.js';

const STORED = path.join(import.meta.dirname, '__snapshots__/scripts-view');
/** The fields whose words a script compares; the other texts change with the files and sentences of a version. */
const WORDS_OF_A_SCRIPT = /\.(?:command|mode|group|kind|severity|preset)$/u;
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

/** Each field of a value with its type, and with its value where a script compares that. */
function fieldsOf(value: unknown, at = ''): string[] {
  if (Array.isArray(value)) return [`${at}[]`, ...value.flatMap((one) => fieldsOf(one, `${at}[]`))];
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).flatMap(([key, one]) => fieldsOf(one, `${at}.${key}`));
  }
  return [
    `${at}: ${WORDS_OF_A_SCRIPT.test(at) ? JSON.stringify(value) : value === null ? 'null' : typeof value}`,
  ];
}

/** The runs of a stored text, each with its exit code and the fields of its report. */
function shapeOf(runs: string): (readonly [run: string, fields: readonly string[]])[] {
  return toLf(runs)
    .trim()
    .split('\n\n')
    .map((run) => {
      const [name = '', report = ''] = run.split('\n');
      return [name, [...new Set(fieldsOf(JSON.parse(report)))].sort()] as const;
    });
}

describe('what a script sees', () => {
  it('has the exit codes and the --json fields of 0.3.2', async () => {
    const before = readFileSync(path.join(STORED, '0.3.2.txt'), 'utf8');
    expect(shapeOf(await jsonRuns())).toEqual(shapeOf(before));
  });

  it('says in --json what is stored', async () => {
    await expect(await jsonRuns()).toMatchFileSnapshot(path.join(STORED, 'now.txt'));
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
