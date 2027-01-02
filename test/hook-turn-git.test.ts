import path from 'node:path';
import * as childProcess from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { configFile } from '../src/hooks/runtime/options.js';
import { sizeOf } from '../src/hooks/runtime/proof/weaker.js';
import { lookAt } from '../src/hooks/runtime/proof/work-change.js';
import { isFeatureWork } from '../src/hooks/runtime/work-files.js';
import { git, tempRepo, writeFiles } from './helpers.js';
import { blockReason, messageOf } from './hook-helpers.js';
import { linesOf, project, projectWithNotes, save, SOURCE, stop } from './hook-turn-helpers.js';

vi.mock('node:child_process', async (original) => {
  const actual = await original<typeof childProcess>();
  return { ...actual, spawnSync: vi.fn(actual.spawnSync) };
});

const actual = await vi.importActual<typeof childProcess>('node:child_process');
const spawn = vi.mocked(childProcess.spawnSync);
const TOO_SLOW = { status: null, signal: 'SIGKILL', stdout: '', stderr: '', error: new Error('ETIMEDOUT') };

/** Lets git run as it is, or use up its time where a word of its command is this one. */
function slowAt(word?: string): void {
  const run = (program: string, args: readonly string[], options: object): unknown => {
    if (word === undefined || !args.includes(word)) return actual.spawnSync(program, args, options);
    vi.setSystemTime(Date.now() + 2000);
    return TOO_SLOW;
  };
  spawn.mockImplementation(run as never);
  spawn.mockClear();
}

const callsOf = (word: string): number =>
  spawn.mock.calls.filter(([, args]) => args?.includes(word) === true).length;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  slowAt();
});

afterEach(() => vi.useRealTimers());

describe('git at the end of a turn', () => {
  it('lists and counts what changed once for proof and the notes together', () => {
    const dir = projectWithNotes();
    slowAt();
    const reason = blockReason(stop(dir));
    expect(reason).toContain('(1)');
    expect(reason).toContain('(2)');
    expect([callsOf('status'), callsOf('--numstat')]).toEqual([1, 1]);
  });

  it('may list and count far more files than a megabyte holds', () => {
    stop(projectWithNotes());
    const asked = spawn.mock.calls.filter(([, args]) =>
      args?.some((word) => ['status', '--numstat'].includes(word)),
    );
    expect(asked.map(([, , options]) => options?.maxBuffer)).toEqual([16_000_000, 16_000_000]);
  });

  it('is asked anew after a test run, which may have changed files', () => {
    const dir = tempRepo({ [SOURCE]: 'export {};\n' });
    const look = lookAt(dir);
    expect(look.change(isFeatureWork)?.files).toEqual([]);
    save(dir, SOURCE, linesOf(3));
    expect(look.change(isFeatureWork)?.files).toEqual([]);
    look.renew();
    expect(look.change(isFeatureWork)?.files).toEqual([SOURCE]);
  });
});

describe('the count of changed lines', () => {
  const sizeIn = (dir: string): unknown => {
    const change = lookAt(dir).change(isFeatureWork);
    return change && sizeOf(change);
  };

  it('has each file by its name, also in a folder of the repository and with odd names', () => {
    const files = { 'src/ä b.ts': 'one\n', 'src/[a].ts': 'one\n' };
    const top = tempRepo({
      'app/package.json': '{}\n',
      'other.ts': 'one\n',
      ...Object.fromEntries(Object.entries(files).map(([name, text]) => [`app/${name}`, text])),
    });
    const dir = path.join(top, 'app');
    writeFiles(top, { 'other.ts': linesOf(50) });
    writeFiles(dir, { 'src/ä b.ts': 'two\n', 'src/[a].ts': 'one\ntwo\n' });
    expect(sizeIn(dir)).toEqual({ files: 2, lines: 3, isAll: true });
  });

  it('has the lines of a renamed file as new ones, and does not know those of one that is no text', () => {
    const dir = tempRepo({ 'src/old.ts': linesOf(5), 'src/data.bin': 'a\0b\n' });
    git(dir, 'mv', 'src/old.ts', 'src/new.ts');
    expect(sizeIn(dir)).toEqual({ files: 1, lines: 5, isAll: true });
    writeFiles(dir, { 'src/data.bin': 'a\0c\n' });
    expect(sizeIn(dir)).toEqual({ files: 2, lines: 5, isAll: false });
  });

  it('has nothing for a staged change that was put back by hand', () => {
    const dir = tempRepo({ 'src/back.ts': 'one\n', 'src/word.ts': 'one\n' });
    writeFiles(dir, { 'src/back.ts': 'two\n', 'src/word.ts': 'two\n' });
    git(dir, 'add', 'src/back.ts');
    writeFiles(dir, { 'src/back.ts': 'one\n' });
    expect(sizeIn(dir)).toEqual({ files: 2, lines: 2, isAll: true });
  });

  it('is not known where git does not answer', () => {
    const dir = project();
    slowAt('--numstat');
    expect(sizeIn(dir)).toEqual({ files: 1, lines: 0, isAll: false });
  });
});

describe('a git too slow to list what changed', () => {
  const LINE = `${BRAND.displayName}: git was too slow to list what changed, so this turn was not fully checked.`;
  const WITH_TESTS = { [configFile()]: '{"options":{"stop-check":{"checks.stop":["npm","test"]}}}' };

  it('is asked once for all parts and told to the person once in a session, and Claude may stop', () => {
    const dir = project(WITH_TESTS);
    slowAt('status');
    const answer = stop(dir);
    expect(callsOf('status')).toBe(1);
    expect(blockReason(answer)).toBeUndefined();
    expect(messageOf(answer)).toContain(LINE);
    expect(messageOf(stop(dir))).toBeUndefined();
    expect(messageOf(stop(dir, 'Changed.', { session_id: 's2' }))).toContain(LINE);
    expect(messageOf(stop(dir))).toBeUndefined();
  });

  it('is not told where git fails for another reason', () => {
    const dir = project();
    git(dir, 'config', 'filter.x.clean', 'cat');
    expect(messageOf(stop(dir))).toBeUndefined();
  });
});
