import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeTypedResult } from '../benchmarks/agent-commands/result.mjs';
import { measuredRows } from '../benchmarks/numbers/block.mjs';
import { accidentRows, typedRows } from '../benchmarks/numbers/list-rows.mjs';
import { differencesBetween, type NumbersResult, readResult } from '../benchmarks/numbers/result-file.mjs';
import { guardSetup } from './bench-guard-helpers.js';
import { REPO_ROOT, tempDir, writeFiles } from './helpers.js';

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
