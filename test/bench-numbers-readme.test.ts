import { readFileSync } from 'node:fs';
import path from 'node:path';
import { format, resolveConfig } from 'prettier';
import { describe, expect, it } from 'vitest';
import { measuredRows, readmeBlock, terminalText, withBlock } from '../benchmarks/numbers/block.mjs';
import {
  differencesBetween,
  machine,
  measuredCommit,
  type NumberRow,
  type NumbersResult,
  readResult,
  writeResult,
} from '../benchmarks/numbers/result-file.mjs';
import type { RoundTrip } from '../benchmarks/numbers/round-trip.mjs';
import { tripDifferences, tripRows } from '../benchmarks/numbers/trips.mjs';
import { commitFiles, git, REPO_ROOT, runScript, tempDir, tempRepo, writeFiles } from './helpers.js';

const VALUES = {
  'everyday.total': 1_600,
  'everyday.passes': 1_550,
  'everyday.asks': 10,
  'everyday.refused': 40,
  'everyday.deletes': 39,
  'everyday.repositories': 17,
  'roundTrip.projects': 25,
  'roundTrip.same': 24,
  'roundTrip.filesEdited': 73,
  'roundTrip.filesChanged': 1,
  'roundTrip.bytesChanged': 1,
  'roundTrip.filesLeft': 0,
  'roundTrip.filesGone': 0,
  'tokens.small': 1_482,
  'tokens.medium': 2_229,
  'tokens.full': 2_479,
  'guard.p50Ms': 52.4,
  'node.startMs': 39.6,
  'package.bytes': 346_400,
  'package.dependencies': 0,
  'package.filesWritten': 57,
  'package.recordsWritten': 29,
};

function result(changes: Record<string, number | undefined> = {}): NumbersResult {
  const all: Record<string, number | undefined> = { ...VALUES, ...changes };
  const values = Object.entries(all);
  const rows = values.flatMap(([id, value]): NumberRow[] => {
    if (value === undefined) return [];
    const trip = id.startsWith('roundTrip.') ? { on: 'public projects' } : {};
    const of = id === 'roundTrip.projects' ? { of: 25 } : {};
    return [{ id, value, unit: 'x', exact: !id.endsWith('Ms'), ...trip, ...of }];
  });
  return { kit: '1.2.3', commit: 'a'.repeat(40), date: '2027-01-02', where: 'a test', rows, differences: [] };
}

const rowOf = (name: string, from: NumbersResult) =>
  measuredRows(from).find(({ what }) => what.includes(name));

function project(readme: string, from = result()): string {
  const root = tempDir();
  writeFiles(root, { 'README.md': readme, 'benchmarks/results/numbers.json': JSON.stringify(from) });
  return root;
}

const script = (root: string, mode: string) =>
  runScript('scripts/readme-benchmark.mjs', { args: [mode, root] });
const textOf = (root: string, file: string): string => readFileSync(path.join(root, file), 'utf8');
const MARKS = '# Kit\n\n<!-- measured:begin -->\n<!-- measured:end -->\n\nAfter.\n';

describe('the block of measured numbers', () => {
  it('puts what the reader gains before what it costs', () => {
    expect(measuredRows(result()).map(({ measured }) => measured)).toEqual([
      '1,550 of 1,600',
      '24 of 25',
      '2,229 tokens',
      '52 ms',
      '346 kB',
    ]);
  });

  it('shows the accidents first, and leaves their row out until they are counted', () => {
    const counted = { total: 48, refused: 30, asks: 10, passes: 8, first: 31, unseen: 12 };
    const changes = Object.entries(counted).map(([name, value]) => [`accidents.${name}`, value] as const);
    const [first] = measuredRows(result(Object.fromEntries(changes)));
    expect(first?.measured).toBe('40 of 48');
    expect(first?.means).toContain('30 are blocked, before 10 you are asked, and 8 pass.');
    expect(first?.means).toContain('after a first count of 31 stopped, so this is no blind test.');
    expect(first?.means).toContain('In at least 12 the damage happened where the guard cannot look');
    expect(readmeBlock(result())).not.toMatch(/accident/i);
  });

  it.each([
    ['Everyday', 'everyday.asks'],
    ['Projects', 'roundTrip.same'],
    ['Read by Claude', 'tokens.full'],
    ['Wait', 'node.startMs'],
    ['Download', 'package.recordsWritten'],
  ])('says "not measured yet" in the row "%s" when %s is missing, and no number', (name, id) => {
    expect(rowOf(name, result({ [id]: undefined }))).toMatchObject({
      measured: 'not measured yet',
      means: '',
    });
  });

  it('hides no bad number of the round trip', () => {
    expect(rowOf('Projects', result())?.means).toContain(
      '73 files of theirs; 1 came back different, by 1 byte in all. Only a backup stays',
    );
    const bad = result({ 'roundTrip.projects': 23, 'roundTrip.filesLeft': 2, 'roundTrip.filesGone': 1 });
    const means = rowOf('Projects', bad)?.means;
    expect(means).toContain('2 files of ours stay behind, besides a backup.');
    expect(means).not.toContain('Only a backup');
    expect(means).toContain('1 file of theirs is missing.');
    expect(means).toContain('2 more projects could not be measured.');
  });

  it('uses no word of ours that a stranger would have to look up', () => {
    expect(readmeBlock(result())).not.toMatch(/\b(?:preset|hook|guard-bash|fixed rule|p50|corpus)\b/i);
  });

  it('shows the same rows in the terminal, without Markdown', () => {
    const text = terminalText(result());
    for (const { measured } of measuredRows(result())) expect(text).toContain(measured);
    expect(text).not.toMatch(/[`*|]|\]\(/);
  });

  it('is left as it is by prettier', async () => {
    const text = `# Kit\n\n${readmeBlock(result())}\n`;
    const filepath = path.join(REPO_ROOT, 'README.md');
    expect(await format(text, { ...(await resolveConfig(filepath)), filepath })).toBe(text);
  });

  it('goes between its marks and nowhere else', () => {
    expect(withBlock('no marks', 'x')).toBeUndefined();
    expect(withBlock(MARKS, 'x')).toBe('# Kit\n\nx\n\nAfter.\n');
    expect(() => withBlock('<!-- measured:end --> <!-- measured:begin -->', 'x')).toThrow('once after it');
    expect(() => withBlock(`${MARKS}${MARKS}`, 'x')).toThrow('once');
  });
});

describe('scripts/readme-benchmark.mjs', () => {
  it('writes the block, and then finds nothing to correct', () => {
    const root = project(MARKS);
    expect(script(root, '--check').status).toBe(1);
    expect(script(root, '--write').status).toBe(0);
    expect(textOf(root, 'README.md')).toBe(MARKS.replace(/<!--[^]*-->/, () => readmeBlock(result())));
    expect(textOf(root, 'benchmarks/results/readme-block.md')).toBe(`${readmeBlock(result())}\n`);
    expect(script(root, '--check').status).toBe(0);
  });

  it('fails on one changed digit in the README, and names both lines', () => {
    const root = project(MARKS);
    script(root, '--write');
    writeFiles(root, { 'README.md': textOf(root, 'README.md').replace('1,550 of', '1,590 of') });
    const { status, stderr } = script(root, '--check');
    expect(status).toBe(1);
    expect(stderr).toMatch(/README\.md, line \d+\n {2}stands: .*1,590 of.*\n {2}should: .*1,550 of/);
  });

  it('agrees with the files in this repository, whose README holds both marks', () => {
    const readme = textOf(REPO_ROOT, 'README.md');
    expect(readme).toContain('<!-- measured:begin -->');
    expect(readme).toContain('<!-- measured:end -->');
    expect(script(REPO_ROOT, '--check')).toMatchObject({ status: 0, stderr: '' });
  });

  it('leaves a README without the marks alone', () => {
    const root = project('# Kit\n');
    script(root, '--write');
    expect(textOf(root, 'README.md')).toBe('# Kit\n');
    expect(script(root, '--check').status).toBe(0);
  });
});

describe('the result file', () => {
  it('reads what it wrote, and names what is missing or no number', async () => {
    const root = tempDir();
    const broken = '{"kit":"1","commit":"a","date":"b","where":"c","rows":[{"id":"x","value":null}]}';
    writeFiles(root, { 'empty.json': '{}', 'bad.json': broken });
    await writeResult(path.join(root, 'good.json'), result());
    expect(textOf(root, 'good.json')).toMatch(/^ {4}\{ "id": "tokens\.small", "value": 1482, .* \},$/m);
    expect(readResult(path.join(root, 'good.json'))).toEqual(result());
    expect(() => readResult(path.join(root, 'empty.json'))).toThrow('has no "kit"');
    expect(() => readResult(path.join(root, 'bad.json'))).toThrow('a row without an id or a number');
  });

  it('compares only what every machine measures the same, on the same projects', () => {
    const stored = result();
    expect(differencesBetween(stored, result({ 'guard.p50Ms': 99, 'tokens.small': undefined }))).toEqual([]);
    expect(differencesBetween(stored, result({ 'tokens.small': 1_490 }))).toEqual([
      'tokens.small is 1490 here and 1482 in the file',
    ]);
    const examples = result({ 'roundTrip.same': 4 });
    const rows = examples.rows.map((row) =>
      row.on === undefined ? row : { ...row, on: 'example projects' },
    );
    expect(differencesBetween(stored, { ...examples, rows })).toEqual([]);
  });

  it('names the commit of the release while the kit is the same, so that a reader finds it', () => {
    const dir = tempRepo({ 'src/a.ts': 'a\n', 'package.json': '{}\n' });
    const release = git(dir, 'rev-parse', 'HEAD').trim();
    expect(measuredCommit('1.2.3', dir)).toBe(release);
    git(dir, 'tag', '-a', 'v1.2.3', '-m', 'v1.2.3');
    commitFiles(dir, { 'docs.md': 'new\n' }, { message: 'docs' });
    expect(measuredCommit('1.2.3', dir)).toBe(release);
    const changed = commitFiles(dir, { 'src/a.ts': 'b\n' }, { message: 'code' });
    expect(measuredCommit('1.2.3', dir)).toBe(changed);
    writeFiles(dir, { 'src/a.ts': 'c\n' });
    expect(measuredCommit('1.2.3', dir)).toBe(`${changed} with changes`);
  });

  it('names GitHub’s machine with its run, and never the name of a computer', () => {
    expect(machine({ GITHUB_ACTIONS: 'true', GITHUB_RUN_ID: '42' })).toMatch(/^GitHub's .+, run 42$/);
    expect(machine({ HOSTNAME: 'mine', USER: 'me' })).toMatch(
      /^a computer with \w+ \(\w+\), Node\.js [\d.]+$/,
    );
  });
});

describe('the sums over several round trips', () => {
  const clean: RoundTrip = {
    files: 10,
    added: ['x'],
    edited: ['a.md', 'b.md'],
    writtenAgain: [],
    changed: [],
    left: [],
    backup: 3,
    gone: [],
  };
  const trips = {
    on: 'public projects',
    trips: [
      { project: 'one', trip: clean },
      {
        project: 'two',
        trip: { ...clean, changed: [{ file: 'a.md', before: 5, after: 6, bytes: 1 }], left: ['new.md'] },
      },
      { project: 'three', problem: 'the download is over 400 MB' },
      { project: 'four', trip: { ...clean, left: ['old.md'] } },
      { project: 'five', trip: { ...clean, gone: ['b.md'] } },
    ],
  };

  it('counts a project that could not be measured as missing, not as good', () => {
    const values = Object.fromEntries(
      tripRows(trips).map(({ id, value }) => [id.replace('roundTrip.', ''), value]),
    );
    expect(values).toMatchObject({
      projects: 4,
      same: 1,
      filesEdited: 8,
      filesChanged: 1,
      bytesChanged: 1,
      filesLeft: 2,
      filesGone: 1,
    });
    expect(tripRows(trips)[0]).toMatchObject({ value: 4, of: 5 });
  });

  it('names everything that differs', () => {
    expect(tripDifferences(trips)).toEqual([
      { project: 'two', file: 'a.md', bytes: 1 },
      { project: 'two', file: 'new.md', problem: 'left behind' },
      { project: 'three', problem: 'the download is over 400 MB' },
      { project: 'four', file: 'old.md', problem: 'left behind' },
      { project: 'five', file: 'b.md', problem: 'missing' },
    ]);
  });
});
