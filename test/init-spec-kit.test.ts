import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { SetUpProblem, SpecKit } from '../src/cli/spec-kit.js';
import { fixtureCopy, writeFiles } from './helpers.js';
import { type InitSetup, KIT, runInit, runUninstall, runUpdate, unfolded } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { NEXT } from './update-helpers.js';

const { commands, knownGood } = KIT.compose.specKit;
const BY_HAND = `To add it, run: ${commands.join(' && ')}`;
const STAYS = 'The specify program stays installed. To remove it, run: uv tool uninstall specify-cli';
const CONFIG = `${TEST_BRAND.stateDir}/config.json`;
const LOCK = `${TEST_BRAND.stateDir}/lock.json`;
const REFUSED: SetUpProblem = { reason: 'the folder is not empty', refused: true, ran: true };
/** What Spec Kit writes for Claude Code, as far as these tests need it. */
const FILES = {
  '.specify/init-options.json': '{ "ai": "claude" }\n',
  '.specify/memory/constitution.md': '# Constitution\r\n',
  '.claude/skills/speckit-plan/SKILL.md': '---\nname: speckit-plan\ndescription: Plan.\n---\n\nPlan it.\n',
};
const WITH = ['--with', 'speckit'];
/** The answer before the offer: the size. */
const CHOSEN = ['medium'] as const;
/** A terminal where the user says yes to the install of Spec Kit and yes to the plan. */
const YES: InitSetup = { interactive: true, answers: [...CHOSEN, true, true] };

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
    unsafe: () => undefined,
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
    const ran = await runInit(app(), WITH, {
      ...setup,
      interactive: true,
      answers: [...CHOSEN, false, true],
    });
    const question = ran.asked[1] ?? '';
    expect(question).toMatch(/^Install Spec Kit now\?/);
    for (const part of [...commands, 'PyPI', 'replaces another version', '.specify/', 'speckit-*']) {
      expect(question).toContain(part);
    }
    expect(ran.defaults[1]).toBe(false);
    expect(ran.transcript.indexOf('[? Install Spec Kit')).toBeLessThan(
      ran.transcript.indexOf('your own lines stay as they are'),
    );
    expect(ran.code).toBe(0);
    expect(ran.stdout).toContain('Add Spec Kit:');
    expect(installCli).not.toHaveBeenCalled();
  });

  it.each([
    ['--yes alone', ['--yes'], {}],
    ['--with in a script', ['--yes', '--with', 'speckit'], {}],
    ['--json', ['--json', '--yes', '--with', 'speckit'], { interactive: true }],
    ['--yes on a terminal', ['--yes', '--with', 'speckit'], { interactive: true }],
    ['--dry-run on a terminal', ['--dry-run', ...WITH], YES],
    ['--install-superpowers', ['--dry-run', '--install-superpowers'], {}],
    ['Ctrl+C at the question', WITH, { interactive: true, answers: [...CHOSEN, undefined] }],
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
    expect(ran.asked).toEqual(['Write these files?']);
    expect(ran.stdout).toContain('Add Spec Kit:');
    expect(installCli).not.toHaveBeenCalled();
  });

  it('installs the pinned version after a yes, and leaves the commands out of the next steps', async () => {
    const { installCli, setUp, setup } = fake();
    const ran = await runInit(app(), WITH, { ...setup, ...YES });
    expect(ran.code).toBe(0);
    expect(installCli.mock.calls).toEqual([[knownGood.version]]);
    expect(setUp.mock.calls).toEqual([[false]]);
    expect(ran.stdout).toContain('Spec Kit is installed.');
    expect(ran.stdout).not.toContain('Add Spec Kit:');
  });

  it('says so and starts nothing when the project has a .specify', async () => {
    const dir = app();
    writeFiles(dir, FILES);
    const { installCli, setup } = fake();
    const ran = await runInit(dir, WITH, { ...setup, ...YES });
    expect(ran.stdout).toContain('This project already has a .specify, so nothing was started for Spec Kit.');
    expect(ran.stdout).not.toContain('Add Spec Kit:');
    expect(installCli).not.toHaveBeenCalled();
  });

  it('says that uv is missing, asks nothing and prints the commands', async () => {
    const { installCli, setup } = fake({ hasUv: () => false });
    const ran = await runInit(app(), WITH, { ...setup, interactive: true, answers: [...CHOSEN, true] });
    expect(ran.stderr).toContain('Spec Kit needs uv, and there is no uv on PATH');
    expect(ran.asked.at(-1)).toBe('Write these files?');
    expect(ran.stdout).toContain('Add Spec Kit:');
    expect(installCli).not.toHaveBeenCalled();
  });

  it('says why it starts nothing where Spec Kit would write through a link, asks nothing and prints the commands', async () => {
    const { installCli, setup } = fake({ unsafe: () => '".claude" is a link' });
    const ran = await runInit(app(), WITH, { ...setup, interactive: true, answers: [...CHOSEN, true] });
    expect(ran.stderr).toContain('Spec Kit was not started: ".claude" is a link.');
    expect(ran.asked.at(-1)).toBe('Write these files?');
    expect(ran.stdout).toContain('Add Spec Kit:');
    expect(installCli).not.toHaveBeenCalled();
  });

  it('says that a set-up that ran and failed may have left files, and prints only the command that is left', async () => {
    const { setup } = fake({ problems: [{ reason: 'disk full', refused: false, ran: true }] });
    const ran = await runInit(app(), WITH, { ...setup, ...YES });
    expect(ran.stderr).toContain('failed (disk full). It may have left files in .specify/ and');
    expect(ran.stderr).toContain(`To add it, run: ${commands.at(-1) ?? ''}\n`);
  });

  it('says nothing of files when the set-up never ran', async () => {
    const { setup } = fake({ problems: [{ reason: 'no --here', refused: false, ran: false }] });
    const ran = await runInit(app(), WITH, { ...setup, ...YES });
    expect(ran.stderr).toContain('failed (no --here). To add it, run:');
  });

  it('ends well after a failure, with one line that has the commands to run by hand', async () => {
    const { setUp, setup } = fake({ installCli: () => 'error: no network' });
    const ran = await runInit(app(), WITH, { ...setup, ...YES });
    expect(ran.code).toBe(0);
    const lines = ran.stderr.split('\n').filter((line) => line.includes('Spec Kit'));
    expect(lines).toEqual([`Warning: Installing Spec Kit failed (error: no network). ${BY_HAND}`]);
    expect(ran.stdout).toContain('Start Claude Code, or start it again if it is open');
    expect(ran.stdout).not.toContain('Add Spec Kit:');
    expect(setUp).not.toHaveBeenCalled();
  });
});

describe('init and --force', () => {
  it('asks a second time, warned and defaulting to no, and a no ends only this step', async () => {
    const { setUp, setup } = fake({ problems: [REFUSED] });
    const answers = [...CHOSEN, true, false, true];
    const ran = await runInit(app(), WITH, { ...setup, interactive: true, answers });
    expect(ran.asked[2]).toMatch(/^Spec Kit stopped, .* --force\. It replaces files .* without asking$/);
    expect(ran.defaults[2]).toBe(false);
    expect(setUp.mock.calls).toEqual([[false]]);
    expect(ran.stderr).not.toContain('failed');
    expect(ran.stdout).toContain(`To do it later, run: ${commands.at(-1) ?? ''}\n${STAYS}\n`);
    expect(ran.stdout).not.toContain('Add Spec Kit:');
    expect([ran.code, ran.asked.at(-1)]).toEqual([0, 'Write these files?']);
  });

  it.each([
    ['Ctrl+C at it', [undefined]],
    ['a no to it and to the plan', [false, false]],
  ])('says after %s that specify stays, and how to remove it', async (_name, last) => {
    const { setup } = fake({ problems: [REFUSED] });
    const answers = [...CHOSEN, true, ...last];
    const ran = await runInit(app(), WITH, { ...setup, interactive: true, answers });
    expect(ran.code).toBe(1);
    expect(unfolded(ran.stdout)).toContain(`Stopped. ${TEST_BRAND.displayName} wrote nothing. ${STAYS}`);
    expect(ran.stdout).toContain('   uv tool uninstall specify-cli\n');
  });

  it('passes it after that yes', async () => {
    const { setUp, setup } = fake({ problems: [REFUSED] });
    const answers = [...CHOSEN, true, true, true];
    const ran = await runInit(app(), WITH, { ...setup, interactive: true, answers });
    expect(setUp.mock.calls).toEqual([[false], [true]]);
    expect(ran.stdout).toContain('Spec Kit is installed.');
  });

  it('does not ask it after another failure', async () => {
    const { setUp, setup } = fake({ problems: [{ reason: 'claude not found', refused: false, ran: true }] });
    const ran = await runInit(app(), WITH, { ...setup, ...YES });
    expect(ran.asked.slice(2)).toEqual(['Write these files?']);
    expect(setUp.mock.calls).toEqual([[false]]);
  });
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
    const ran = await runInit(app(), WITH, Object.defineProperty(how, 'git', { get: askGit }));
    expect(steps.slice(1, 3)).toEqual(['git', 'Install Spec']);
    expect(ran.stderr).toMatch(/^Warning: Commit first: Spec Kit may replace files, .* uncommitted changes/);
  });

  it('does not take the files of Spec Kit for uncommitted changes of the user', async () => {
    const { setup } = fake();
    const states: ('clean' | 'dirty')[] = ['clean', 'dirty'];
    const how: InitSetup = { ...setup, interactive: true, answers: [...CHOSEN, true, true] };
    const ran = await runInit(app(), WITH, Object.defineProperty(how, 'git', { get: () => states.shift() }));
    expect([ran.code, ran.stderr]).toEqual([0, '']);
  });

  it('says that the files of Spec Kit stay when the user says no to the plan', async () => {
    const dir = app();
    const { setup } = fake();
    const ran = await runInit(dir, WITH, { ...setup, interactive: true, answers: [...CHOSEN, true, false] });
    expect(ran.code).toBe(1);
    expect(ran.stdout).toContain(
      `Stopped. ${TEST_BRAND.displayName} wrote nothing. What Spec Kit wrote stays.`,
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
    const ran = await runInit(dir, WITH, { ...fake({ files }).setup, ...YES });
    expect(ran.code).toBe(2);
    expect(textsOf(dir, files)).toEqual(Object.values(files));
    expect(existsSync(path.join(dir, `${why}${TEST_BRAND.sidecarSuffix}`))).toBe(true);
  });

  it('are never in the lock, and update and uninstall leave them byte for byte', async () => {
    const dir = app();
    await runInit(dir, WITH, { ...fake().setup, ...YES });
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
    await runInit(dir, WITH, { ...setup, ...YES });
    const again = await runInit(dir, [], { ...setup, interactive: true });
    expect([again.code, again.asked]).toEqual([0, []]);
    expect(again.stdout).toContain('Everything is in place already. Nothing was written.');
    expect(again.stdout).not.toContain('Spec Kit');
    expect(setUp).toHaveBeenCalledTimes(1);
  });
});
