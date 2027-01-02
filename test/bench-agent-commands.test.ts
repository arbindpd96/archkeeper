import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { commandsIn, type TypedCommand, withoutDoubles } from '../benchmarks/agent-commands/commands.mjs';
import {
  bySha256,
  drawList,
  listText,
  poolOf,
  sha256,
  sharesOf,
} from '../benchmarks/agent-commands/lists.mjs';
import {
  readTypedResult,
  type TypedCommandsResult,
  whyNotCount,
  writeTypedResult,
} from '../benchmarks/agent-commands/result.mjs';
import { measuredRows } from '../benchmarks/numbers/block.mjs';
import { countsOf, forEachOf, lineVerdict } from '../benchmarks/numbers/guard-verdicts.mjs';
import { readResult } from '../benchmarks/numbers/result-file.mjs';
import { REPO_ROOT, runScript, tempDir, writeFiles } from './helpers.js';

const FOLDER = path.join(REPO_ROOT, 'benchmarks/agent-commands');
const SOURCE = { commit: 'a'.repeat(40), file: 'full.jsonl' };
const stored = (name: string): unknown => JSON.parse(readFileSync(path.join(FOLDER, name), 'utf8'));

function typed(command: string, id = command): TypedCommand {
  return { command, id, cwd: '/home/dev/app', project: '/home/dev/app', home: '/home/dev', ...SOURCE };
}

const bash = (command: unknown, id: string) => ({ type: 'tool_use', name: 'Bash', id, input: { command } });
const assistant = (cwd: string, ...content: unknown[]) => ({ type: 'assistant', cwd, message: { content } });
const session = (...rows: unknown[]): string => rows.map((row) => JSON.stringify(row)).join('\n');

describe('the commands in a session', () => {
  it('are the texts given to Bash by the assistant, with the folders of the session', () => {
    const text = session(
      { type: 'user', cwd: '/home/dev/app', message: { content: [bash('typed by the user', '0')] } },
      assistant('/home/dev/app/src', { type: 'text', text: 'ls' }, bash(' npm test\n', '1')),
      assistant('/home/dev/app', bash(' ', '2'), bash(7, '3'), { ...bash('x', '4'), name: 'Read' }),
    );
    expect(commandsIn(text, SOURCE)).toEqual({
      calls: [{ ...typed('npm test', '1'), cwd: '/home/dev/app/src' }],
      unreadable: 0,
    });
  });

  it.each([
    ['/Users/dev/work/app', '/Users/dev'],
    ['/workspace/app', '/root'],
  ])('takes the home folder from the project %s', (cwd, home) => {
    expect(commandsIn(session(assistant(cwd, bash('ls', '1'))), SOURCE).calls[0]?.home).toBe(home);
  });

  it('counts a row it cannot read, and goes on', () => {
    const text = `{"type":\n\n${session(assistant('/home/dev/app', bash('ls', '1')))}`;
    const { calls, unreadable } = commandsIn(text, SOURCE);
    expect([calls.length, unreadable]).toEqual([1, 1]);
  });

  it('count once when a resumed session repeats a call, and twice when the text was typed again', () => {
    expect(withoutDoubles([typed('ls', '1'), typed('ls', '1'), typed('ls', '2')])).toHaveLength(2);
  });
});

describe('the draw', () => {
  const calls = (...commands: string[]) => commands.map((command, index) => typed(command, String(index)));

  it('puts the different commands of each project in an order nobody chose', () => {
    const pool = poolOf([
      { repo: 'b/two', calls: calls('ls', 'pwd') },
      { repo: 'a/one', calls: calls('ls', 'tsc', 'ls') },
    ]);
    expect(pool.map(({ repo }) => repo)).toEqual(['a/one', 'b/two']);
    const [one, two] = pool.map(({ commands }) => commands.map(({ command, times }) => [command, times]));
    expect(one).toEqual(bySha256(['ls', 'tsc'], (text) => text).map((text) => [text, text === 'ls' ? 2 : 1]));
    expect(two).toEqual([['pwd', 1]]);
  });

  it.each([
    [[10, 10, 10], 9, [3, 3, 3]],
    [[1, 10, 10], 9, [1, 4, 4]],
    [[10, 10, 10], 10, [4, 3, 3]],
    [[2, 1], 9, [2, 1]],
    [[], 9, []],
  ])('shares between projects of the sizes %j: %i are %j', (sizes, wanted, shares) => {
    expect(sharesOf(sizes, wanted)).toEqual(shares);
  });

  it('draws the second list without any command of the first', () => {
    const many = Array.from({ length: 20 }, (_, index) => `echo ${String(index)}`);
    const pool = poolOf([{ repo: 'a/one', calls: calls(...many) }]);
    const first = drawList(pool, { size: 10 });
    const second = drawList(pool, {
      size: 10,
      without: new Set(first.map(({ command }) => sha256(command))),
    });
    expect([...first, ...second].map(({ command }) => command).sort()).toEqual([...many].sort());
    expect(listText(drawList(pool, { size: 10 }))).toBe(listText(first));
  });

  it('writes no list into this repository', () => {
    const { status, stderr } = runScript('benchmarks/agent-commands/draw.mjs', {
      args: ['--out', path.join(FOLDER, 'lists')],
    });
    expect(status).toBe(2);
    expect(stderr).toContain('lies inside this repository');
  });

  it('needs the file that pins the sources, and takes no other', () => {
    const out = tempDir();
    const draw = (...args: string[]) =>
      runScript('benchmarks/agent-commands/draw.mjs', { args: ['--out', out, ...args] });
    expect(draw()).toMatchObject({
      status: 2,
      stderr: expect.stringContaining('name the file that pins the sources') as string,
    });
    writeFiles(out, { 'other.json': '[]' });
    expect(draw('--sources', path.join(out, 'other.json'))).toMatchObject({
      status: 1,
      stderr: expect.stringContaining('is not the file whose SHA-256 lists.json names') as string,
    });
  });
});

describe('the verdict in the folders of another computer', () => {
  const setup = {
    hooksDir: path.join(REPO_ROOT, 'dist/hooks'),
    project: path.join(REPO_ROOT, 'examples/ts-app'),
    session: { home: '/home/dev', project: '/home/dev/app', cwd: '/home/dev/app' },
  };
  const verdictsWith = (lines: string[], rules: string[]) =>
    forEachOf(lines, (line) => lineVerdict(line, { ...setup, rules }));

  it('knows the home and the project of the session', async () => {
    const lines = ['rm -rf /home/dev', 'rm -rf /home/dev/app/dist', 'npm test'];
    expect(await verdictsWith(lines, [])).toEqual(['refused', 'passes', 'passes']);
  });

  it('counts a command once: what a fixed rule refuses neither passes nor asks', async () => {
    const lines = ['ls', 'rm -rf dist', 'git reset --hard; rm -rf dist', 'git reset --hard', 'rm -rf ~'];
    expect(await verdictsWith(lines, [])).toEqual(['passes', 'passes', 'asks', 'asks', 'refused']);
    const met = await verdictsWith(lines, ['rm -rf']);
    expect(met).toEqual(['passes', 'fixedRule', 'fixedRule', 'asks', 'refused']);
    expect(countsOf(met)).toEqual({ total: 5, passes: 1, asks: 1, refused: 3, fixedRule: 2 });
  });
});

describe('the published files', () => {
  const lists = stored('lists.json') as { second: { sha256: string } };

  it('judge by the second list', () => {
    expect(readTypedResult(path.join(FOLDER, 'result.json')).list.sha256).toBe(lists.second.sha256);
  });

  it('name nobody’s home folder', () => {
    for (const name of readdirSync(FOLDER)) {
      expect(readFileSync(path.join(FOLDER, name), 'utf8')).not.toMatch(/\/(?:Users|home)\/[a-z]/);
    }
  });
});

describe('the result', () => {
  const kit = { guardSha256: 'b'.repeat(64), passes: 1_900, asks: 90, refused: 10, fixedRule: 4 };
  const list = { sha256: 'c'.repeat(64), commands: 2_000, projects: 15 };
  const counted: TypedCommandsResult = {
    date: '2027-01-02',
    list,
    kits: [
      { ...kit, version: '1.0.0' },
      { ...kit, version: '1.1.0', passes: 1_950, asks: 40 },
    ],
  };
  const none = { guardSha256: null, passes: null, asks: null, refused: null, fixedRule: null };
  const empty = { ...counted, date: null, kits: counted.kits.map(({ version }) => ({ version, ...none })) };
  const rowFrom = (result?: TypedCommandsResult) =>
    measuredRows(readResult(path.join(REPO_ROOT, 'benchmarks/results/numbers.json')), result).find(
      ({ what }) => what.includes('Claude Code typed'),
    );

  it('shows both versions side by side, and what the newer one still stops', () => {
    const row = rowFrom(counted);
    expect(row?.measured).toBe('1.0.0: 1,900 of 2,000 · 1.1.0: 1,950 of 2,000');
    expect(row?.means).toContain('15 public projects, most of them of one company, mostly in Go.');
    expect(row?.means).toContain(
      'In 1.1.0 you are asked before 40, and 10 are blocked, 4 of them only for words such as `rm -rf`.',
    );
  });

  it('comes from one count of the second list, with the two versions it names', () => {
    const count = { sha256: list.sha256, versions: ['1.0.0', '1.1.0'], write: true };
    const other = 'd'.repeat(64);
    expect(whyNotCount(empty, count)).toBeUndefined();
    expect(whyNotCount(empty, { ...count, write: false })).toContain('which is counted once');
    expect(whyNotCount(empty, { ...count, sha256: other, write: false })).toBeUndefined();
    expect(whyNotCount(empty, { ...count, sha256: other })).toContain('only the second list counts');
    expect(whyNotCount(empty, { ...count, versions: ['1.0.0', '1.0.0'] })).toContain(
      'not for 1.0.0 and 1.0.0',
    );
    expect(whyNotCount(counted, count)).toContain('holds the count of 2027-01-02');
    expect(whyNotCount(counted, { ...count, write: false })).toBeUndefined();
  });

  it('says "not measured yet" before the count, and is left out without a list', () => {
    expect(rowFrom(empty)?.measured).toBe('not measured yet');
    expect(rowFrom(empty)?.means).not.toMatch(/asked|null/);
    expect(rowFrom()).toBeUndefined();
  });

  it('is read as it was written, and refused when its counts do not add up', async () => {
    const file = path.join(tempDir(), 'result.json');
    await writeTypedResult(file, counted);
    expect(readTypedResult(file)).toEqual(counted);
    const [older] = counted.kits;
    writeFiles(path.dirname(file), {
      'result.json': JSON.stringify({ ...counted, kits: [{ ...older, asks: 91 }] }),
    });
    expect(() => readTypedResult(file)).toThrow('the answers of 1.0.0 add up to 2001, not to 2000');
    writeFiles(path.dirname(file), {
      'result.json': JSON.stringify({ ...counted, kits: [{ ...older, asks: null }] }),
    });
    expect(() => readTypedResult(file)).toThrow('1.0.0 needs all its counts');
    writeFiles(path.dirname(file), {
      'result.json': JSON.stringify({ ...counted, kits: [{ ...older, fixedRule: 11 }] }),
    });
    expect(() => readTypedResult(file)).toThrow('1.0.0 has more commands refused by a rule than refused');
  });
});
