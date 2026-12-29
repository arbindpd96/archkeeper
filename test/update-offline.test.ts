import * as childProcess from 'node:child_process';
import dns from 'node:dns';
import net from 'node:net';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { gitState } from '../src/cli/git-state.js';
import { BRAND } from '../src/core/brand.js';
import { calmPrograms } from './doctor-install-helpers.js';
import { allFindingsAt, brokenMemoryProject } from './doctor-projects.js';
import { fixtureCopy, tempDir } from './helpers.js';
import { runDoctor, runInit, runUninstall, runUpdate } from './init-helpers.js';
import { configure, edit, NEXT } from './update-helpers.js';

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

/** The git subcommand of every program started; fails when one was not git, or was started another way. */
function gitCommands(): string[] {
  expect(programsStarted()).toEqual(['spawnSync']);
  return vi.mocked(childProcess.spawnSync).mock.calls.map(([file, args = []]) => {
    expect(path.basename(file, '.exe')).toBe('git');
    return args.find((word) => ['config', 'rev-parse', 'check-ignore'].includes(word)) ?? args.join(' ');
  });
}

// Spies that throw on any connection, name lookup or fetch, so a test can count them.
function refusingNetwork(): readonly { mock: { calls: unknown[] } }[] {
  const refuse = (): never => {
    throw new Error('network');
  };
  const fetch = vi.fn(refuse);
  vi.stubGlobal('fetch', fetch);
  return [
    vi.spyOn(net.Socket.prototype, 'connect').mockImplementation(refuse),
    vi.spyOn(dns, 'lookup').mockImplementation(refuse),
    fetch,
  ];
}

describe('update, uninstall and doctor stay offline (ADR-0018)', () => {
  it('starts no program and reaches for no network: a check, a dry run, an asked and a scripted run', async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes'])).code).toBe(0);
    vi.clearAllMocks();
    const network = refusingNetwork();
    configure(dir, { modules: { remove: ['knowledge'] } });
    const runs = [
      await runUpdate(dir, ['--check'], NEXT),
      await runUpdate(dir, ['--dry-run'], NEXT),
      await runUpdate(dir, [], { ...NEXT, interactive: true, answers: [true] }),
      await runUpdate(dir, ['--yes', '--json'], { ...NEXT, version: '1.2.0' }),
    ];
    expect(runs.map((run) => run.code)).toEqual([1, 0, 0, 0]);
    expect(programsStarted()).toEqual([]);
    expect(network.map((spy) => spy.mock.calls.length)).toEqual([0, 0, 0]);
  });

  it('uninstall starts no program and reaches for no network either: a dry run, an asked and a scripted run', async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes'])).code).toBe(0);
    edit(dir, '.claude/skills/why/SKILL.md', (text) => `${text}\nAsk Ada first.\n`);
    vi.clearAllMocks();
    const network = refusingNetwork();
    const runs = [
      await runUninstall(dir, ['--dry-run', '--force']),
      await runUninstall(dir, ['--force'], { interactive: true, answers: [false, false] }),
      await runUninstall(dir, ['--yes', '--json']),
    ];
    expect(runs.map((run) => run.code)).toEqual([0, 1, 2]);
    expect(programsStarted()).toEqual([]);
    expect(network.map((spy) => spy.mock.calls.length)).toEqual([0, 0, 0]);
  });

  it('doctor reaches for no network, and starts only git beside the programs it is given', async () => {
    const { dir } = await brokenMemoryProject();
    const programs = calmPrograms();
    vi.clearAllMocks();
    const network = refusingNetwork();
    const { code } = await runDoctor(dir, [], { brand: BRAND, programs });
    expect(code).toBe(1);
    expect(programs.tested.length).toBeGreaterThan(5);
    expect(gitCommands()).toContain('check-ignore');
    expect(network.map((spy) => spy.mock.calls.length)).toEqual([0, 0, 0]);
  });

  it('doctor --badge names a web address and reaches for no network', async () => {
    const { dir } = await brokenMemoryProject();
    vi.clearAllMocks();
    const network = refusingNetwork();
    const { stdout } = await runDoctor(dir, ['--badge'], { brand: BRAND, programs: calmPrograms() });
    expect(stdout).toContain('](https://img.shields.io/badge/');
    expect(gitCommands()).toContain('check-ignore');
    expect(network.map((spy) => spy.mock.calls.length)).toEqual([0, 0, 0]);
  });

  it('its memory checks start nothing but git, to ask what is ignored', async () => {
    const { dir } = await brokenMemoryProject();
    vi.clearAllMocks();
    const network = refusingNetwork();
    expect(allFindingsAt(dir).length).toBeGreaterThan(10);
    expect(new Set(gitCommands())).toEqual(new Set(['config', 'rev-parse', 'check-ignore']));
    expect(network.map((spy) => spy.mock.calls.length)).toEqual([0, 0, 0]);
  });

  it('sees a program the kit does start, so the check above is not vacuous', () => {
    expect(gitState(tempDir())).toBe('not-a-repo');
    expect(programsStarted()).not.toEqual([]);
  });
});
