import * as childProcess from 'node:child_process';
import dns from 'node:dns';
import { existsSync, readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { gitState } from '../src/cli/git-state.js';
import { fixtureCopy, tempDir, writeFiles } from './helpers.js';
import { projectText } from './install-helpers.js';
import { runInit, unfolded } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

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

const CONFIG = `${TEST_BRAND.stateDir}/config.json`;
const SUPERPOWERS =
  'Add Superpowers: claude plugin install superpowers@claude-plugins-official --scope project';
const SPEC_KIT =
  'Add Spec Kit: uv tool install specify-cli==1.2.1, then specify init --here --integration claude';
const WARNING =
  'Commit first: specify init --here may replace files. Read specify init --help before --force.';

interface Json {
  readonly compose: unknown;
  readonly plan: readonly { readonly ops: readonly { readonly kind: string }[] }[];
  readonly nextSteps: readonly string[];
}

function configOf(dir: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path.join(dir, CONFIG), 'utf8')) as Record<string, unknown>;
}

function writeConfig(dir: string, compose: object): void {
  writeFiles(dir, { [CONFIG]: `${JSON.stringify({ preset: 'medium', compose }, null, 2)}\n` });
}

/** The spied `node:child_process` functions that were called, whatever module called them. */
function programsStarted(): string[] {
  return Object.entries(childProcess)
    .filter(([, member]) => vi.isMockFunction(member) && member.mock.calls.length > 0)
    .map(([name]) => name);
}

function changesOf(stdout: string): readonly { readonly kind: string }[] {
  return (JSON.parse(stdout) as Json).plan.flatMap((entry) => entry.ops).filter((op) => op.kind !== 'skip');
}

describe('init composes with Superpowers and Spec Kit where --with names them (#39, ADR-0008)', () => {
  it('asks nothing about them, records nothing and names the flag last of all', async () => {
    const { dir } = fixtureCopy('ts-app');
    const result = await runInit(dir, [], { interactive: true, answers: ['medium', true] });
    expect([result.code, result.asked.slice(1)]).toEqual([0, ['Write these files?']]);
    expect(Object.hasOwn(configOf(dir), 'compose')).toBe(false);
    expect(result.stdout).not.toContain('Add Superpowers');
    expect(result.stdout).not.toContain('Add Spec Kit');
    expect(unfolded(result.stdout)).toMatch(
      /Superpowers and Spec Kit\. --with adds them, see: [^:]+ --help $/,
    );
  });

  it('says nothing of them where the config has made the choice', async () => {
    const { dir } = fixtureCopy('ts-app');
    writeConfig(dir, { superpowers: false, specKit: false });
    const result = await runInit(dir, [], { interactive: true, answers: [true] });
    expect([result.code, result.stdout.includes('Ready.')]).toEqual([0, true]);
    expect(result.stdout).not.toMatch(/Superpowers|Spec Kit/);
  });

  it('records --with on a terminal too, and prints the exact commands, then the --force warning', async () => {
    const { dir } = fixtureCopy('ts-app');
    const setup = { interactive: true, answers: ['medium', true, false] };
    const result = await runInit(dir, ['--with', 'superpowers,speckit'], setup);
    expect(result.code).toBe(0);
    expect(configOf(dir).compose).toEqual({ superpowers: true, specKit: true });
    const said = unfolded(result.stdout);
    const places = [SUPERPOWERS, SPEC_KIT.replace(', then ', ' '), WARNING].map((line) => said.indexOf(line));
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((left, right) => left - right));
  });

  it.each([
    ['superpowers,speckit', { superpowers: true, specKit: true }, [SUPERPOWERS, SPEC_KIT, WARNING]],
    ['speckit', { superpowers: false, specKit: true }, [SPEC_KIT, WARNING]],
    [' superpowers ', { superpowers: true, specKit: false }, [SUPERPOWERS]],
  ])('answers it with --with %j in a scripted run', async (names, compose, steps) => {
    const { dir } = fixtureCopy('ts-app');
    const result = await runInit(dir, ['--yes', '--with', names]);
    expect(result.code).toBe(0);
    expect(configOf(dir).compose).toEqual(compose);
    const printed = result.stdout.split('\n').filter((line) => / {2}\d\. (?:Add |Commit first)/.test(line));
    expect(printed.map((line) => line.replace(/^ {2}\d\. /, ''))).toEqual(steps);
  });

  it.each(['superpowers,bmad', '', 'Speckit'])(
    'refuses --with %j, naming the flag, before it writes anything',
    async (names) => {
      const { dir } = fixtureCopy('ts-app');
      const result = await runInit(dir, ['--yes', '--with', names]);
      expect(result.code).toBe(1);
      expect(result.stderr).toMatch(/--with: ".*" is not a tool setup offers/);
      expect(result.stderr).toContain('Try: pass --with superpowers, speckit or superpowers,speckit');
      expect(existsSync(path.join(dir, TEST_BRAND.stateDir))).toBe(false);
    },
  );

  it('takes --yes alone as a no: it records no compose and prints no command', async () => {
    const { dir } = fixtureCopy('ts-app');
    const result = await runInit(dir, ['--yes']);
    expect(result.code).toBe(0);
    expect(Object.hasOwn(configOf(dir), 'compose')).toBe(false);
    expect(result.stdout).not.toMatch(/Superpowers|Spec Kit|specify/);
  });

  it("reuses the config's choice without asking, keeping it as written", async () => {
    const { dir } = fixtureCopy('ts-app');
    writeConfig(dir, { superpowers: true });
    const result = await runInit(dir, [], { interactive: true, answers: [true] });
    expect(result.code).toBe(0);
    expect(result.asked).toEqual(['Write these files?']);
    expect(configOf(dir).compose).toEqual({ superpowers: true });
    expect(unfolded(result.stdout)).toContain(SUPERPOWERS);
    expect(result.stdout).not.toContain('Add Spec Kit');
  });

  it("replaces the config's choice with --with, keeping other keys the user wrote there", async () => {
    const { dir } = fixtureCopy('ts-app');
    writeConfig(dir, { superpowers: true, mine: 'kept' });
    expect((await runInit(dir, ['--yes', '--with', 'speckit'])).code).toBe(0);
    expect(configOf(dir).compose).toEqual({ superpowers: false, mine: 'kept', specKit: true });
  });

  it('plans no operation on a second init, with --with or without, and --json shows the choice', async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes', '--with', 'superpowers,speckit'])).code).toBe(0);
    const before = projectText(dir);
    const plain = await runInit(dir, ['--json']);
    const chosen = await runInit(dir, ['--json', '--with', 'speckit,superpowers']);
    for (const again of [plain, chosen]) {
      expect(again.code).toBe(0);
      expect(changesOf(again.stdout)).toEqual([]);
      expect((JSON.parse(again.stdout) as Json).compose).toEqual({ superpowers: true, specKit: true });
    }
    expect((JSON.parse(plain.stdout) as Json).nextSteps).toEqual([]);
    expect((JSON.parse(chosen.stdout) as Json).nextSteps).toEqual([SUPERPOWERS, SPEC_KIT, WARNING]);
    expect(projectText(dir)).toBe(before);
  });

  it('prints the commands --with asks for even when the run changes nothing', async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes', '--with', 'speckit'])).code).toBe(0);
    const again = await runInit(dir, ['--yes', '--with', 'speckit']);
    expect(again.code).toBe(0);
    expect(again.stdout).toContain(
      `\nNothing to change: the project already matches the plan.\nTo add what --with chose:\n  1. ${SPEC_KIT}\n  2. ${WARNING}\n`,
    );
    expect((await runInit(dir, ['--yes'])).stdout).not.toContain('To add what --with chose:');
  });

  it('lists the exact commands and the warning a yes prints under nextSteps in --json', async () => {
    const result = await runInit(fixtureCopy('ts-app').dir, ['--json', '--yes', '--with', 'speckit']);
    expect(result.code).toBe(0);
    expect((JSON.parse(result.stdout) as Json).nextSteps.slice(-2)).toEqual([SPEC_KIT, WARNING]);
  });
});

describe('init composes offline (#39, ADR-0018)', () => {
  it('starts no program and reaches for no network, answering by --with or on a terminal', async () => {
    const refuse = (): never => {
      throw new Error('network');
    };
    const connect = vi.spyOn(net.Socket.prototype, 'connect').mockImplementation(refuse);
    const lookup = vi.spyOn(dns, 'lookup').mockImplementation(refuse);
    const fetch = vi.fn(refuse);
    vi.stubGlobal('fetch', fetch);
    const scripted = await runInit(fixtureCopy('ts-app').dir, ['--yes', '--with', 'superpowers,speckit']);
    const asked = await runInit(fixtureCopy('py-app').dir, ['--with', 'superpowers,speckit'], {
      interactive: true,
      answers: ['full', true, true, false],
    });
    expect([scripted.code, asked.code]).toEqual([0, 0]);
    expect(asked.stdout).toContain('Add Spec Kit:');
    expect(programsStarted()).toEqual([]);
    expect([connect, lookup, fetch].map((spy) => spy.mock.calls.length)).toEqual([0, 0, 0]);
  });

  it('sees a program the kit does start, so the check above is not vacuous', () => {
    expect(gitState(tempDir())).toBe('not-a-repo');
    expect(programsStarted()).not.toEqual([]);
  });
});
