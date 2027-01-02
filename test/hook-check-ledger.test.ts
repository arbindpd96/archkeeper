import { mkdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { LEDGER, noteRuns, readLedger, type Run } from '../src/hooks/runtime/proof/ledger.js';
import { writeState } from '../src/hooks/runtime/state.js';
import { git, tempDir, tempRepo } from './helpers.js';

const PASSED: Run = { at: 1000, session: 's1', kind: 'test', id: 'aaaaaaaaaaaa', alone: true, ok: true };
const FAILED: Run = { ...PASSED, at: 2000, ok: false, signature: 'bbbbbbbbbbbb' };
const HIDDEN: Run = { ...PASSED, at: 3000, kind: 'lint', alone: false, ok: null };
const COMMIT: Run = { ...PASSED, at: 4000, kind: 'commit', id: 'cccccccccccc', changedAt: 999.5 };
const WRITTEN = { written: true };

const fileOf = (dir: string): string => path.join(dir, BRAND.stateDir, 'local', LEDGER);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the list of checks', () => {
  it('gives back every kind of run as it was noted, the oldest first', () => {
    const dir = tempDir();
    expect(noteRuns(dir, [PASSED, FAILED])).toEqual(WRITTEN);
    expect(noteRuns(dir, [HIDDEN, COMMIT])).toEqual(WRITTEN);
    expect(readLedger(dir)).toEqual({ runs: [PASSED, FAILED, HIDDEN, COMMIT] });
  });

  it('keeps the newest 40 runs', () => {
    const dir = tempDir();
    const runs = Array.from({ length: 41 }, (_, at): Run => ({ ...PASSED, at }));
    noteRuns(dir, runs.slice(0, 40));
    noteRuns(dir, runs.slice(40));
    expect(readLedger(dir)).toEqual({ runs: runs.slice(1) });
  });

  it('is missing until something is noted, and an empty note starts it', () => {
    const dir = tempDir();
    expect(readLedger(dir)).toBe('missing');
    expect(noteRuns(dir, [])).toEqual(WRITTEN);
    expect(readLedger(dir)).toEqual({ runs: [] });
  });

  it('writes nothing for an empty note when the list is there', () => {
    const dir = tempDir();
    noteRuns(dir, [PASSED]);
    const before = statSync(fileOf(dir)).ino;
    expect(noteRuns(dir, [])).toEqual(WRITTEN);
    expect(statSync(fileOf(dir)).ino).toBe(before);
    expect(readLedger(dir)).toEqual({ runs: [PASSED] });
  });

  it('gets a run back that another program dropped, which wrote at the same moment', () => {
    const dir = tempDir();
    const other = `${JSON.stringify({ v: 1, runs: [HIDDEN] })}\n`;
    const wait = vi.spyOn(Atomics, 'wait').mockImplementationOnce(() => {
      writeState(dir, LEDGER, other);
      return 'timed-out';
    });
    expect(noteRuns(dir, [FAILED])).toEqual(WRITTEN);
    expect(readLedger(dir)).toEqual({ runs: [HIDDEN, FAILED] });
    expect(wait).toHaveBeenCalledTimes(2);
  });

  it('keeps the last 40 runs of one long line, written once', () => {
    const dir = tempDir();
    const runs = Array.from({ length: 50 }, (_, at): Run => ({ ...PASSED, at }));
    const wait = vi.spyOn(Atomics, 'wait');
    noteRuns(dir, runs);
    expect(readLedger(dir)).toEqual({ runs: runs.slice(10) });
    expect(wait).toHaveBeenCalledTimes(1);
  });

  it('stays out of git', () => {
    const dir = tempRepo({ 'a.ts': 'export {};\n' });
    noteRuns(dir, [PASSED]);
    expect(git(dir, 'status', '--porcelain', '--untracked-files=all')).toBe('');
  });
});

describe('a damaged list', () => {
  const list = (...runs: readonly unknown[]): string => JSON.stringify({ v: 1, runs });

  it.each([
    ['no JSON', '{"v":1,"runs":['],
    ['nothing at all', ''],
    ['no object', '[]'],
    ['another version', JSON.stringify({ v: 2, runs: [] })],
    ['no runs', JSON.stringify({ v: 1 })],
    ['a run that is no object', list(PASSED, 'test')],
    ['a run with no time', list({ ...PASSED, at: null })],
    ['a run with no session', list({ ...PASSED, session: 1 })],
    ['a run of an unknown kind', list({ ...PASSED, kind: 'deploy' })],
    ['a run with no id', list({ ...PASSED, id: undefined })],
    ['a run that does not say whether it stood alone', list({ ...PASSED, alone: 'yes' })],
    ['a run with no result', list({ ...PASSED, ok: undefined })],
    ['a run with a wrong signature', list({ ...FAILED, signature: 7 })],
    ['a run with a wrong save time', list({ ...COMMIT, changedAt: 'now' })],
    ['a run with a wrong commit before it', list({ ...COMMIT, replaces: 7 })],
  ])('is told from a missing one and replaced by the next note: %s', (_, text) => {
    const dir = tempDir();
    writeState(dir, LEDGER, text);
    expect(readLedger(dir)).toBe('damaged');
    expect(noteRuns(dir, [PASSED])).toEqual(WRITTEN);
    expect(readLedger(dir)).toEqual({ runs: [PASSED] });
  });

  it('is replaced by an empty note too, so that one bad write does not silence the proof for good', () => {
    const dir = tempDir();
    writeState(dir, LEDGER, 'x');
    noteRuns(dir, []);
    expect(readFileSync(fileOf(dir), 'utf8')).toBe('{"v":1,"runs":[]}\n');
  });
});

it('says why a run could not be noted', () => {
  const dir = tempDir();
  mkdirSync(fileOf(dir), { recursive: true });
  expect(noteRuns(dir, [PASSED])).toMatchObject({ written: false, problem: expect.any(String) as string });
});
