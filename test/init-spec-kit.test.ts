import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { SetUpProblem, SpecKit } from '../src/cli/spec-kit.js';
import { fixtureCopy, writeFiles } from './helpers.js';
import { type InitSetup, KIT, runInit, runUninstall, runUpdate } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { NEXT } from './update-helpers.js';

const { commands, knownGood } = KIT.compose.specKit;
const BY_HAND = `To add it, run: ${commands.join(' && ')}`;
const CONFIG = `${TEST_BRAND.stateDir}/config.json`;
const LOCK = `${TEST_BRAND.stateDir}/lock.json`;
const REFUSED: SetUpProblem = { reason: 'the folder is not empty', refused: true };
/** What Spec Kit writes for Claude Code, as far as these tests need it. */
const FILES = {
  '.specify/init-options.json': '{ "ai": "claude" }\n',
  '.specify/memory/constitution.md': '# Constitution\r\n',
  '.claude/skills/speckit-plan/SKILL.md': '---\nname: speckit-plan\ndescription: Plan.\n---\n\nPlan it.\n',
};
/** The answers up to the offer: the preset, then Spec Kit in the select. */
const CHOSEN = ['medium', 'speckit'] as const;

interface Fake {
  readonly installCli: ReturnType<typeof vi.fn<SpecKit['installCli']>>;
  readonly setUp: ReturnType<typeof vi.fn<SpecKit['setUp']>>;
  readonly setup: InitSetup;
}

/** Spec Kit whose steps are spies; `setUp` gives each problem in turn, then writes `files` and works. */
function fake(
  how: Partial<SpecKit> & { problems?: SetUpProblem[]; files?: Record<string, string> } = {},
): Fake {
  const { problems = [], files = FILES, ...rest } = how;
  const left = [...problems];
  const installCli = vi.fn<SpecKit['installCli']>(rest.installCli ?? (() => undefined));
  const setUp = vi.fn<SpecKit['setUp']>();
  const specKit = (rootReal: string): SpecKit => ({
    isSetUp: () => existsSync(path.join(rootReal, '.specify')),
    hasUv: () => true,
    ...rest,
    installCli,
    setUp: setUp.mockImplementation(() => {
      const problem = left.shift();
      if (problem === undefined) writeFiles(rootReal, files);
      return problem;
    }),
  });
  return { installCli, setUp, setup: { specKit } };
}

function textsOf(dir: string, files: object): string[] {
  return Object.keys(files).map((file) => readFileSync(path.join(dir, file), 'utf8'));
}

function app(): string {
  return fixtureCopy('ts-app').dir;
}

describe('init installs Spec Kit only after a clear yes (ADR-0008, ADR-0018)', () => {
  it('asks once, before the plan, with both commands and where they go, and defaults to no', async () => {
    const { installCli, setup } = fake();
    const ran = await runInit(app(), [], { ...setup, interactive: true, answers: [...CHOSEN, false, true] });
    const question = ran.asked[2] ?? '';
    expect(question).toMatch(/^Install Spec Kit now\?/);
    for (const part of [...commands, 'PyPI', 'replaces another version', '.specify/', 'speckit-*']) {
      expect(question).toContain(part);
    }
    expect(ran.defaults[2]).toBe(false);
    expect(ran.transcript.indexOf('[? Install Spec Kit')).toBeLessThan(ran.transcript.indexOf('Plan:'));
    expect(ran.code).toBe(0);
    expect(ran.stdout).toContain('Add Spec Kit:');
    expect(installCli).not.toHaveBeenCalled();
  });

  it.each([
    ['--yes alone', ['--yes'], {}],
    ['--with in a script', ['--yes', '--with', 'speckit'], {}],
    ['--json', ['--json', '--yes', '--with', 'speckit'], { interactive: true }],
    ['--yes on a terminal', ['--yes', '--with', 'speckit'], { interactive: true }],
    ['--dry-run', ['--yes', '--dry-run', '--install-spec-kit'], {}],
    ['--install-spec-kit in a script without --yes', ['--install-spec-kit'], {}],
    ['--install-superpowers', ['--dry-run', '--install-superpowers'], {}],
    ['Ctrl+C at the question', [], { interactive: true, answers: [...CHOSEN, undefined] }],
  ] satisfies [string, string[], InitSetup][])('starts nothing with %s', async (_name, args, how) => {
    const { installCli, setUp, setup } = fake();
    await runInit(app(), args, { ...setup, ...how });
    expect([installCli, setUp].map((spy) => spy.mock.calls.length)).toEqual([0, 0]);
  });

  it('never asks because of a choice the config brought, and prints the commands as before', async () => {
    const dir = app();
    writeFiles(dir, { [CONFIG]: JSON.stringify({ preset: 'medium', compose: { specKit: true } }) });
    const { installCli, setup } = fake();
    const ran = await runInit(dir, [], { ...setup, interactive: true, answers: [true] });
    expect(ran.asked).toEqual(['Apply this plan?']);
    expect(ran.stdout).toContain('Add Spec Kit:');
    expect(installCli).not.toHaveBeenCalled();
  });

  it('installs the pinned version after a yes, and leaves the commands out of the next steps', async () => {
    const { installCli, setUp, setup } = fake();
    const ran = await runInit(app(), [], { ...setup, interactive: true, answers: [...CHOSEN, true, true] });
    expect(ran.code).toBe(0);
    expect(installCli.mock.calls).toEqual([[knownGood.version]]);
    expect(setUp.mock.calls).toEqual([[false]]);
    expect(ran.stdout).toContain('Spec Kit is installed.');
    expect(ran.stdout).not.toContain('Add Spec Kit:');
  });

  it('takes --install-spec-kit with --yes as the yes, and keeps the Superpowers choice', async () => {
    const dir = app();
    const { setUp, setup } = fake();
    await runInit(dir, ['--yes', '--with', 'superpowers'], setup);
    const ran = await runInit(dir, ['--json', '--yes', '--install-spec-kit'], setup);
    expect(ran.code).toBe(0);
    expect(setUp.mock.calls).toEqual([[false]]);
    expect(JSON.parse(ran.stdout)).toMatchObject({
      compose: { superpowers: true, specKit: true },
      specKit: 'installed',
    });
  });

  it('says so and starts nothing when the project has a .specify', async () => {
    const dir = app();
    writeFiles(dir, FILES);
    const { installCli, setup } = fake();
    const ran = await runInit(dir, ['--yes', '--install-spec-kit'], setup);
    expect(ran.stdout).toContain('Spec Kit is already set up here');
    expect(ran.stdout).not.toContain('Add Spec Kit:');
    expect(installCli).not.toHaveBeenCalled();
  });

  it('says that uv is missing, asks nothing and prints the commands', async () => {
    const { installCli, setup } = fake({ hasUv: () => false });
    const ran = await runInit(app(), [], { ...setup, interactive: true, answers: [...CHOSEN, true] });
    expect(ran.stderr).toContain('Spec Kit needs uv, and there is no uv on PATH');
    expect(ran.asked.at(-1)).toBe('Apply this plan?');
    expect(ran.stdout).toContain('Add Spec Kit:');
    expect(installCli).not.toHaveBeenCalled();
  });

  it('ends well after a failure, with one line that has the commands to run by hand', async () => {
    const { setUp, setup } = fake({ installCli: () => 'error: no network' });
    const ran = await runInit(app(), ['--yes', '--install-spec-kit'], setup);
    expect(ran.code).toBe(0);
    const lines = ran.stderr.split('\n').filter((line) => line.includes('Spec Kit'));
    expect(lines).toEqual([`Warning: Installing Spec Kit failed (error: no network). ${BY_HAND}`]);
    expect(ran.stdout).toContain('Next steps:');
    expect(ran.stdout).not.toContain('Add Spec Kit:');
    expect(setUp).not.toHaveBeenCalled();
  });
});

describe('init and --force', () => {
  it('asks a second time, warned and defaulting to no, and a no ends only this step', async () => {
    const { setUp, setup } = fake({ problems: [REFUSED] });
    const answers = [...CHOSEN, true, false, true];
    const ran = await runInit(app(), [], { ...setup, interactive: true, answers });
    expect(ran.asked[3]).toMatch(/^Spec Kit stopped, .* --force\. It replaces files .* without asking$/);
    expect(ran.defaults[3]).toBe(false);
    expect(setUp.mock.calls).toEqual([[false]]);
    expect(ran.stderr).toContain(`failed (${REFUSED.reason}). ${BY_HAND}`);
    expect([ran.code, ran.asked.at(-1)]).toEqual([0, 'Apply this plan?']);
  });

  it('passes it after that yes', async () => {
    const { setUp, setup } = fake({ problems: [REFUSED] });
    const answers = [...CHOSEN, true, true, true];
    const ran = await runInit(app(), [], { ...setup, interactive: true, answers });
    expect(setUp.mock.calls).toEqual([[false], [true]]);
    expect(ran.stdout).toContain('Spec Kit is installed.');
  });

  it('asks it on a terminal even with --install-spec-kit, and not after another failure', async () => {
    const refusing = fake({ problems: [REFUSED] });
    const how = { interactive: true, answers: ['medium', false, true] };
    const ran = await runInit(app(), ['--install-spec-kit'], { ...refusing.setup, ...how });
    expect(ran.asked[1]).toMatch(/^Spec Kit stopped/);
    const failing = fake({ problems: [{ reason: 'claude not found', refused: false }] });
    const args = ['--install-spec-kit'];
    const other = await runInit(app(), args, {
      ...failing.setup,
      interactive: true,
      answers: ['medium', true],
    });
    expect(other.asked.at(-1)).toBe('Apply this plan?');
    expect(failing.setUp.mock.calls).toEqual([[false]]);
  });

  it.each([[['--yes', '--install-spec-kit']], [['--json', '--yes', '--install-spec-kit']]])(
    'never passes it with %j, on a terminal or without one',
    async (args) => {
      for (const interactive of [true, false]) {
        const { setUp, setup } = fake({ problems: [REFUSED] });
        const ran = await runInit(app(), args, { ...setup, interactive });
        expect([ran.code, ran.asked]).toEqual([0, []]);
        expect(setUp.mock.calls).toEqual([[false]]);
      }
    },
  );
});

describe('init, git and Spec Kit', () => {
  it('says to commit first, before the question, in a project with uncommitted changes', async () => {
    const { setup } = fake();
    const steps: string[] = [];
    const how: InitSetup = {
      ...setup,
      interactive: true,
      answers: [...CHOSEN, false, true, true],
      whileAsking: (question) => steps.push(question.split(' ', 2).join(' ')),
    };
    const askGit = (): string => {
      steps.push('git');
      return 'dirty';
    };
    const ran = await runInit(app(), [], Object.defineProperty(how, 'git', { get: askGit }));
    expect(steps.slice(2, 4)).toEqual(['git', 'Install Spec']);
    expect(ran.stderr).toMatch(/^Warning: Commit first: Spec Kit may replace files, .* uncommitted changes/);
  });

  it('does not take the files of Spec Kit for uncommitted changes of the user', async () => {
    const { setup } = fake();
    const states: ('clean' | 'dirty')[] = ['clean', 'dirty'];
    const how: InitSetup = { ...setup, interactive: true, answers: [...CHOSEN, true, true] };
    const ran = await runInit(app(), [], Object.defineProperty(how, 'git', { get: () => states.shift() }));
    expect([ran.code, ran.stderr]).toEqual([0, '']);
  });

  it('says that the files of Spec Kit stay when the user says no to the plan', async () => {
    const dir = app();
    const { setup } = fake();
    const ran = await runInit(dir, [], { ...setup, interactive: true, answers: [...CHOSEN, true, false] });
    expect(ran.code).toBe(1);
    expect(ran.stdout).toContain(
      `Cancelled. ${TEST_BRAND.displayName} wrote nothing. What Spec Kit wrote stays.`,
    );
    expect(textsOf(dir, FILES)).toEqual(Object.values(FILES));
    expect(existsSync(path.join(dir, CONFIG))).toBe(false);
  });
});

describe('the files of Spec Kit are the user’s', () => {
  it('are on disk before the plan, so that one with a kit name is kept and the kit’s goes beside it', async () => {
    const dir = app();
    const why = '.claude/skills/why/SKILL.md';
    const files = { ...FILES, [why]: '---\nname: why\ndescription: Theirs.\n---\n\nTheirs.\n' };
    const ran = await runInit(dir, ['--yes', '--install-spec-kit'], fake({ files }).setup);
    expect(ran.code).toBe(2);
    expect(textsOf(dir, files)).toEqual(Object.values(files));
    expect(existsSync(path.join(dir, `${why}${TEST_BRAND.sidecarSuffix}`))).toBe(true);
  });

  it('are never in the lock, and update and uninstall leave them byte for byte', async () => {
    const dir = app();
    await runInit(dir, ['--yes', '--install-spec-kit'], fake().setup);
    expect(readFileSync(path.join(dir, LOCK), 'utf8')).not.toMatch(/specify|speckit/);
    expect((await runUpdate(dir, ['--yes'], { ...NEXT })).code).toBe(0);
    expect(textsOf(dir, FILES)).toEqual(Object.values(FILES));
    expect((await runUninstall(dir, ['--yes'], { ...NEXT })).code).toBe(0);
    expect(existsSync(path.join(dir, LOCK))).toBe(false);
    expect(textsOf(dir, FILES)).toEqual(Object.values(FILES));
  });

  it('leave a second init nothing to do, not even a question', async () => {
    const dir = app();
    const { setUp, setup } = fake();
    await runInit(dir, ['--yes', '--install-spec-kit'], setup);
    const again = await runInit(dir, [], { ...setup, interactive: true });
    expect([again.code, again.asked]).toEqual([0, []]);
    expect(again.stdout).toContain('Nothing to change: the project already matches the plan.');
    expect(again.stdout).not.toContain('Spec Kit');
    expect(setUp).toHaveBeenCalledTimes(1);
  });
});
