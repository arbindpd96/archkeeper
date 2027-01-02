import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeTypedResult } from '../benchmarks/agent-commands/result.mjs';
import { measuredRows } from '../benchmarks/numbers/block.mjs';
import { contextRows, movedSinceCount } from '../benchmarks/numbers/context-counts.mjs';
import { accidentRows, typedRows } from '../benchmarks/numbers/list-rows.mjs';
import { differencesBetween, type NumbersResult, readResult } from '../benchmarks/numbers/result-file.mjs';
import { guardSetup } from './bench-guard-helpers.js';
import { REPO_ROOT, runScript, tempDir, writeFiles } from './helpers.js';

const ACCIDENTS = path.join(REPO_ROOT, 'benchmarks/accidents');
const sumOf = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex');
const stored = readResult(path.join(REPO_ROOT, 'benchmarks/results/numbers.json'));
const withRows = (rows: NumbersResult['rows']): NumbersResult => ({ ...stored, rows });

describe('the rows of the commands behind accidents', () => {
  it('are counted on the list they name, and bring the README its row', async () => {
    const dir = tempDir();
    const file = path.join(dir, 'list.json');
    const entry = { source: 'https://example.com', date: '2026-01-02' };
    const entries = ['rm -rf ~', 'npm test'].map((command) => ({ ...entry, command }));
    writeFiles(dir, { 'list.json': JSON.stringify(entries) });
    const rows = await accidentRows({ file, setup: guardSetup() });
    const values = Object.fromEntries(rows.map(({ id, value }) => [id, value]));
    expect(values).toEqual({
      'accidents.total': 2,
      'accidents.refused': 1,
      'accidents.asks': 0,
      'accidents.passes': 1,
      'accidents.first': 21,
      'accidents.unseen': 21,
    });
    expect(new Set(rows.map(({ list }) => list))).toEqual(new Set([sumOf(file)]));
    expect(rows.filter(({ source }) => source !== undefined).map(({ id }) => id)).toEqual([
      'accidents.first',
      'accidents.unseen',
    ]);
    expect(measuredRows(withRows(rows))[0]?.measured).toBe('1 of 2');
  });

  it('follow a rule that lies beside the list unchanged', () => {
    const page = readFileSync(path.join(ACCIDENTS, 'README.md'), 'utf8');
    expect(page).toContain(sumOf(path.join(ACCIDENTS, 'accidents-rule.md')));
  });
});

describe('the rows of the commands Claude Code typed', () => {
  const list = { sha256: 'c'.repeat(64), commands: 10, projects: 2 };
  const none = { guardSha256: null, passes: null, asks: null, refused: null, fixedRule: null };
  const counts = { guardSha256: 'b'.repeat(64), passes: 8, asks: 1, refused: 1, fixedRule: 1 };

  it('are copied from the one count, and there are none before it', async () => {
    const file = path.join(tempDir(), 'result.json');
    await writeTypedResult(file, { date: null, list, kits: [{ version: '1.0.0', ...none }] });
    expect(typedRows(file)).toEqual([]);
    await writeTypedResult(file, { date: '2027-01-02', list, kits: [{ version: '1.0.0', ...counts }] });
    const rows = typedRows(file);
    expect(rows.map(({ id, value }) => [id, value])).toEqual([
      ['typed.1.0.0.total', 10],
      ['typed.1.0.0.passes', 8],
      ['typed.1.0.0.asks', 1],
      ['typed.1.0.0.refused', 1],
      ['typed.1.0.0.fixedRule', 1],
    ]);
    expect(rows[0]).toMatchObject({ list: list.sha256, source: 'benchmarks/agent-commands/result.json' });
  });

  it('are never compared with a count on another list', () => {
    const row = { id: 'typed.1.0.0.passes', value: 8, unit: 'commands', exact: true, list: 'a' };
    expect(differencesBetween(withRows([row]), withRows([row]))).toEqual([]);
    expect(differencesBetween(withRows([row]), withRows([{ ...row, list: 'b' }]))).toEqual([
      'typed.1.0.0.passes was counted on another list than the one in the file',
    ]);
  });
});

describe('the rows of what Claude reads at every start', () => {
  it("are Claude Code's own count, and the README's row then gives them in place of our estimate", () => {
    const dir = tempDir();
    const counts = {
      claudeCode: '1.2.3',
      date: '2027-01-02',
      new: { small: 1_349, medium: 1_824, full: 1_950 },
      largest: { small: 1_803, medium: 2_771, full: 3_199 },
      plugin: 170,
      estimated: {},
    };
    writeFiles(dir, { 'counts.json': JSON.stringify(counts) });
    const rows = contextRows(path.join(dir, 'counts.json'));
    const source = '/context all in Claude Code 1.2.3, 2027-01-02';
    expect(rows[1]).toMatchObject({ id: 'context.new.medium', value: 1_824, unit: 'tokens', source });
    const estimates = stored.rows.filter(({ id }) => id.startsWith('tokens.'));
    const row = measuredRows(withRows([...estimates, ...rows])).find(({ what }) =>
      what.startsWith('Read by'),
    );
    expect(row?.measured).toBe('about 1,800 tokens');
    expect(row?.means).toBe(
      'In a new project, about 0.9% of a session that holds 200,000. ' +
        'The smallest setup takes about 1,300, the largest about 2,000. ' +
        'Long notes can add about 500 to 1,200. ' +
        "The plugin's agents add 170. Counted by Claude Code (`/context`).",
    );
  });

  it('need a new count once our estimate has moved by more than 5%, and the README takes no others', () => {
    const counted = {
      id: 'context.largest.medium',
      value: 2_771,
      unit: 'tokens',
      exact: true,
      estimated: 2_000,
    };
    const now = (value: number) => [counted, { id: 'tokens.medium', value, unit: 'tokens', exact: true }];
    expect([1_900, 2_100].map((value) => movedSinceCount(now(value)))).toEqual([[], []]);
    const moved = 'medium was 2000 tokens by our estimate when Claude Code counted it, and is 2101 now';
    expect(movedSinceCount(now(2_101))).toEqual([moved]);

    const root = tempDir();
    const results = JSON.stringify(withRows(now(2_101)));
    writeFiles(root, { 'README.md': '# Kit\n', 'benchmarks/results/numbers.json': results });
    for (const mode of ['--write', '--check']) {
      const { status, stderr } = runScript('scripts/readme-benchmark.mjs', { args: [mode, root] });
      expect([status, stderr]).toEqual([1, expect.stringContaining(moved)]);
    }
  });

  it('carry the estimate of their day for each size', () => {
    const estimated = contextRows().filter((row) => row.estimated !== undefined);
    expect(estimated.map(({ id }) => id)).toEqual([
      'context.largest.small',
      'context.largest.medium',
      'context.largest.full',
    ]);
  });
});
