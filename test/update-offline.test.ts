import * as childProcess from 'node:child_process';
import dns from 'node:dns';
import net from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { gitState } from '../src/cli/git-state.js';
import { fixtureCopy, tempDir } from './helpers.js';
import { runInit, runUpdate } from './init-helpers.js';
import { configure, NEXT } from './update-helpers.js';

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof childProcess>();
  const spied = ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork'] as const;
  return { ...actual, ...Object.fromEntries(spied.map((name) => [name, vi.fn(actual[name])])) };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

/** The spied `node:child_process` functions that were called, whatever module called them. */
function programsStarted(): string[] {
  return Object.entries(childProcess)
    .filter(([, member]) => vi.isMockFunction(member) && member.mock.calls.length > 0)
    .map(([name]) => name);
}

describe('update stays offline (ADR-0018)', () => {
  it('starts no program and reaches for no network: a check, a dry run, an asked and a scripted run', async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes'])).code).toBe(0);
    vi.clearAllMocks();
    const refuse = (): never => {
      throw new Error('network');
    };
    const connect = vi.spyOn(net.Socket.prototype, 'connect').mockImplementation(refuse);
    const lookup = vi.spyOn(dns, 'lookup').mockImplementation(refuse);
    const fetch = vi.fn(refuse);
    vi.stubGlobal('fetch', fetch);
    configure(dir, { modules: { remove: ['knowledge'] } });
    const runs = [
      await runUpdate(dir, ['--check'], NEXT),
      await runUpdate(dir, ['--dry-run'], NEXT),
      await runUpdate(dir, [], { ...NEXT, interactive: true, answers: [true] }),
      await runUpdate(dir, ['--yes', '--json'], { ...NEXT, version: '1.2.0' }),
    ];
    expect(runs.map((run) => run.code)).toEqual([1, 0, 0, 0]);
    expect(programsStarted()).toEqual([]);
    expect([connect, lookup, fetch].map((spy) => spy.mock.calls.length)).toEqual([0, 0, 0]);
  });

  it('sees a program the kit does start, so the check above is not vacuous', () => {
    expect(gitState(tempDir())).toBe('not-a-repo');
    expect(programsStarted()).not.toEqual([]);
  });
});
