import { existsSync, readFileSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FIRST_TASK_FILE, guidedChoices, type Tracking } from '../src/cli/init-guided.js';
import type { InitFlags } from '../src/cli/init-run.js';
import { sessionStart } from '../src/hooks/runtime/memory/session-start.js';
import { SESSION_START_CAPS } from '../src/hooks/runtime/memory/start-caps.js';
import { canSymlink, fixtureCopy, tempDir, writeFiles } from './helpers.js';
import { injectedContext, memoryText } from './hook-helpers.js';
import { type InitRan, KIT, runInit, runUninstall, runUpdate, unfolded } from './init-helpers.js';
import { projectText } from './install-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

const CONFIG = `${TEST_BRAND.stateDir}/config.json`;
const BUILDING = 'What are you building? (one line, or Enter to skip)';
const TRACKING = 'How much should the agent keep track of?';
const KIT_TERM = /preset|module|hook|skill|stack/i;
const PLAIN_CLOSING =
  'Next steps:\n' +
  '  1. Open Claude Code in this folder: claude (close it first if it is already open)\n' +
  '  2. Say: start\n' +
  `  3. Your notes are in ${FIRST_TASK_FILE}\n`;
const CLOSING =
  '   1. Open Claude Code in this folder: claude (close it first if it is already open)\n' +
  '   2. Say: start\n' +
  `   3. Your notes are in ${FIRST_TASK_FILE}\n`;

interface Config {
  readonly preset: string;
  readonly modules?: { readonly add: string[]; readonly remove: string[] };
  readonly options?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
}

const textOf = (dir: string, file: string): string => readFileSync(path.join(dir, file), 'utf8');
const configOf = (dir: string): Config => JSON.parse(textOf(dir, CONFIG)) as Config;
const hasFirstTask = (dir: string): boolean => existsSync(path.join(dir, FIRST_TASK_FILE));

function guided(
  dir: string,
  answers: readonly (string | boolean | undefined)[],
  args: readonly string[] = [],
): Promise<InitRan> {
  return runInit(dir, ['--guided', ...args], { interactive: true, answers });
}

describe('guidedChoices maps the answers to the flags a plain init takes', () => {
  const TRACKED: readonly [Tracking | undefined, InitFlags][] = [
    ['basics', { preset: 'small' }],
    ['reasons', { preset: 'medium' }],
    ['tests', { preset: 'full', stopCheck: true }],
    [undefined, {}],
  ];
  const building = 'a recipe site';
  const options = { 'first-task': { building } };

  it.each(TRACKED)('with tracking %s, a typed line and the first task', (tracking, flags) => {
    expect(guidedChoices({}, { building, tracking, firstTask: true })).toEqual({
      flags: { ...flags, modules: '+first-task' },
      options,
    });
  });

  it.each(TRACKED)('with tracking %s, no typed line and the first task', (tracking, flags) => {
    expect(guidedChoices({}, { building: '', tracking, firstTask: true })).toEqual({
      flags: { ...flags, modules: '+first-task' },
    });
  });

  it.each(TRACKED)('with tracking %s and no first task, with a typed line or none', (tracking, flags) => {
    expect(guidedChoices({}, { building, tracking, firstTask: false })).toEqual({ flags });
    expect(guidedChoices({}, { building: '', tracking, firstTask: false })).toEqual({ flags });
  });

  it('keeps every other flag, and adds the first task to the modules already given', () => {
    const given = { guided: true, dryRun: true, stack: 'ts', modules: '-knowledge' };
    expect(guidedChoices(given, { building: '', tracking: 'basics', firstTask: true }).flags).toEqual({
      ...given,
      preset: 'small',
      modules: '-knowledge,+first-task',
    });
  });
});

describe('init --guided on a terminal', () => {
  it('asks two plain questions, none with a kit term, then only for the yes', async () => {
    const { dir } = fixtureCopy('ts-app');
    const ran = await guided(dir, ['a recipe site for my family', 'reasons', true]);
    expect(ran.code).toBe(0);
    expect(ran.asked).toHaveLength(3);
    expect(ran.asked[0]).toBe(BUILDING);
    expect(ran.asked[1]).toContain(TRACKING);
    expect(ran.defaults[1]).toBe('reasons');
    expect(ran.asked[2]).toBe('Write these files?');
    for (const question of ran.asked) expect(question).not.toMatch(KIT_TERM);
    expect(configOf(dir)).toMatchObject({
      preset: 'medium',
      modules: { add: ['first-task'], remove: [] },
      options: { 'first-task': { building: 'a recipe site for my family' } },
    });
    expect(ran.stdout.endsWith(CLOSING)).toBe(true);
  });

  it.each([
    ['basics', 'small'],
    ['reasons', 'medium'],
    ['tests', 'full'],
  ])('writes for %s what plain init writes for %s, and the first task beside it', async (answer, preset) => {
    const { dir } = fixtureCopy('ts-app');
    const plain = fixtureCopy('ts-app').dir;
    const agrees = preset === 'full' ? [true] : [];
    expect((await guided(dir, ['', answer, ...agrees, true])).code).toBe(0);
    const stopCheck = preset === 'full' ? ['--stop-check'] : [];
    expect((await runInit(plain, ['--yes', '--preset', preset, ...stopCheck])).code).toBe(0);
    for (const file of ['CLAUDE.md', 'AGENTS.md', '.claude/settings.json']) {
      expect(textOf(dir, file), file).toBe(textOf(plain, file));
    }
    expect(configOf(dir).options?.['stop-check']).toEqual(configOf(plain).options?.['stop-check']);
    expect([hasFirstTask(dir), hasFirstTask(plain)]).toEqual([true, false]);
  });

  it('offers to run the tests with the exact command, saying it runs without asking', async () => {
    const { dir } = fixtureCopy('py-app');
    const ran = await guided(dir, ['', 'tests', true, true]);
    expect(ran.asked[1]).toContain(
      'Also run your tests, "pytest", without asking, before the agent says it is done',
    );
    expect(ran.asked[1]).toContain('even code the agent writes or downloads; they must end on their own');
    expect(ran.stdout).toContain('The stop check runs "pytest" before Claude stops');
    expect(ran.stdout).toMatch(/Say: start\n.*Your notes are in \S+\n$/);
    expect(configOf(dir).options?.['stop-check']).toEqual({ 'checks.stop': ['pytest'] });
  });

  it.each([
    ['no test command is detected', {}, []],
    [
      'the module that runs it is left out',
      { 'package.json': '{"scripts":{"test":"vitest run"}}' },
      ['--modules', '-stop-check'],
    ],
  ])('does not offer to run the tests where %s', async (_name, files, args) => {
    const dir = tempDir();
    writeFiles(dir, files);
    const ran = await guided(dir, ['', 'basics', true], args);
    expect(ran.code).toBe(0);
    expect(ran.asked[1]).not.toContain('Also run your tests');
  });

  it.each([
    ['the first question', [undefined]],
    ['the second question', ['a game', undefined]],
  ])('writes nothing when %s is cancelled', async (_name, answers) => {
    const { dir } = fixtureCopy('ts-app');
    const before = projectText(dir);
    const ran = await guided(dir, answers);
    expect(ran.code).toBe(1);
    expect(ran.stdout).toContain('Stopped. Nothing was written.');
    expect(projectText(dir)).toBe(before);
  });

  it('asks nothing a flag answers, and keeps the safety question about git', async () => {
    const { dir } = fixtureCopy('ts-app');
    const setup = { interactive: true, git: 'dirty', answers: ['', true, true] } as const;
    const ran = await runInit(dir, ['--guided', '--preset', 'small'], setup);
    expect(ran.asked).toEqual([BUILDING, 'Go on anyway?', 'Write these files?']);
    expect(configOf(dir).preset).toBe('small');
  });

  it('says in one sentence how to get git before it asks to go on without, which a plain init does not', async () => {
    const setup = { interactive: true, git: 'not-a-repo', answers: ['', false] } as const;
    const [dir, other] = [tempDir(), tempDir()];
    for (const folder of [dir, other]) writeFiles(folder, { 'CLAUDE.md': '# Mine\n' });
    const ran = await runInit(dir, ['--guided', '--preset', 'small'], setup);
    const sentence = 'To be able to undo any change, answer No, run git init here, ';
    expect(unfolded(ran.transcript)).toMatch(new RegExp(`${sentence}[^?]+\\. \\[\\? Go on anyway\\?\\]`));
    expect([ran.code, ran.asked]).toEqual([1, [BUILDING, 'Go on anyway?']]);
    const plain = await runInit(other, ['--preset', 'small'], { ...setup, answers: [false] });
    expect(plain.stdout).not.toContain('git init');
  });

  it('names git init in the plan, and asks nothing about git, in an empty folder', async () => {
    const setup = { interactive: true, git: 'not-a-repo', answers: ['', true] } as const;
    const ran = await runInit(tempDir(), ['--guided', '--preset', 'small'], setup);
    expect([ran.code, ran.asked]).toEqual([0, [BUILDING, 'Write these files?']]);
    expect(unfolded(ran.stdout)).toContain('type git init to be able to undo later changes');
  });

  it('takes --stop-check as the answer to the tracking question, and does what it does with full', async () => {
    const { dir } = fixtureCopy('py-app');
    const ran = await guided(dir, ['', true], ['--stop-check']);
    expect([ran.code, ran.asked]).toEqual([0, [BUILDING, 'Write these files?']]);
    expect(configOf(dir)).toMatchObject({
      preset: 'full',
      options: { 'stop-check': { 'checks.stop': ['pytest'] } },
    });
  });

  it('prints what --with chose before its three closing lines', async () => {
    const { dir } = fixtureCopy('ts-app');
    const ran = await runInit(dir, ['--guided', '--yes', '--with', 'superpowers']);
    expect(ran.stdout).toMatch(/1\. Add Superpowers: .*\n {2}2\. Open Claude Code .*\n {2}3\. Say: start\n/);
  });
});

describe('init --guided without questions', () => {
  it.each([
    ['--yes on a terminal', ['--yes'], true],
    ['--yes without a terminal', ['--yes'], false],
  ])('uses the defaults with %s', async (_name, args, interactive) => {
    const { dir } = fixtureCopy('ts-app');
    const ran = await runInit(dir, ['--guided', ...args], { interactive });
    expect([ran.code, ran.asked]).toEqual([0, []]);
    expect(configOf(dir)).toMatchObject({ preset: 'medium', modules: { add: ['first-task'] } });
    expect(configOf(dir).options?.['first-task']).toBeUndefined();
    expect(textOf(dir, FIRST_TASK_FILE)).toContain('What the person is building: not said yet\n');
    expect(ran.stdout.endsWith(interactive ? CLOSING : PLAIN_CLOSING)).toBe(true);
  });

  it('without a terminal or --yes, asks nothing and needs the flag, as plain init does', async () => {
    const { dir } = fixtureCopy('ts-app');
    const ran = await runInit(dir, ['--guided']);
    expect([ran.code, ran.asked]).toEqual([1, []]);
    expect(ran.stderr).toContain('pass --yes to apply the plan');
    expect(hasFirstTask(dir)).toBe(false);
  });

  it('gives the three closing lines as nextSteps with --json', async () => {
    const { dir } = fixtureCopy('ts-app');
    const ran = await runInit(dir, ['--guided', '--yes', '--json']);
    const { nextSteps } = JSON.parse(ran.stdout) as { nextSteps: string[] };
    expect(nextSteps).toHaveLength(3);
    expect(nextSteps[1]).toBe('Say: start');
  });
});

describe('the guided first task', () => {
  it('is written where the module says, by --guided alone', () => {
    const manifest = KIT.modules.get('first-task')?.manifest;
    expect(manifest?.presets).toEqual([]);
    expect(manifest?.files.map(({ to, strategy }) => [to, strategy])).toEqual([
      [FIRST_TASK_FILE, 'create-only'],
    ]);
  });

  it("is the active feature, and its whole next step fits small's SessionStart cap with the longest line", async () => {
    const { dir } = fixtureCopy('ts-app');
    const longest = 'W'.repeat(120);
    expect((await guided(dir, [`${longest}W`, 'basics', true])).code).toBe(0);
    const context = injectedContext(
      sessionStart.answer({ payload: { source: 'startup' } }, { projectDir: dir, home: tempDir() }),
    );
    expect(context).toContain('the active feature is first-task');
    const nextStep = /## Next step\n\n([\s\S]*?)\n\n## Gotchas/.exec(textOf(dir, FIRST_TASK_FILE))?.[1];
    expect(nextStep).toContain('run `/save`');
    expect(context).toContain(`## Next step\n${nextStep ?? 'missing'}\n\n## Goal\n`);
    expect(context).toContain(`What the person is building: ${longest}\n`);
    expect(context.length).toBeLessThanOrEqual(SESSION_START_CAPS.small);
    expect(context).not.toContain('(truncated)');
  });

  it.each([
    ['a feature is in progress', { 'docs/features/login/MEMORY.md': memoryText() }],
    ['a first task was finished before', { [FIRST_TASK_FILE]: memoryText({ status: 'done' }) }],
  ])('is not added, and not asked about, where %s', async (_name, files) => {
    const { dir } = fixtureCopy('ts-app');
    writeFiles(dir, files);
    const ran = await guided(dir, ['basics', true]);
    expect(ran.code).toBe(0);
    expect(ran.asked[0]).toContain(TRACKING);
    expect(configOf(dir).modules).toBeUndefined();
    expect(ran.stdout).toContain('type in Claude Code\n      /start\n');
    expect(ran.stdout).not.toContain('Say: start');
  });

  it.skipIf(!canSymlink()).each([
    ['docs', 'real'],
    ['docs/features', 'real/features'],
  ])('is not added where %s is a symlink, which the hook never follows', async (link, target) => {
    const dir = tempDir();
    writeFiles(dir, { 'package.json': '{}', 'real/features/login/MEMORY.md': memoryText() });
    if (link === 'docs/features') writeFiles(dir, { 'docs/notes.md': 'Mine.\n' });
    symlinkSync(path.join(dir, target), path.join(dir, link), 'dir');
    const ran = await runInit(dir, ['--guided', '--yes', '--modules', '-knowledge,-architecture-map']);
    expect(ran.code, ran.stderr).toBe(0);
    expect(configOf(dir).modules).toMatchObject({ add: [] });
    expect(ran.stdout).not.toContain('Say: start');
  });

  it.each(['-feature-memory', '-first-task'])('is not added with --modules %s', async (modules) => {
    const { dir } = fixtureCopy('ts-app');
    const ran = await runInit(dir, ['--guided', '--yes', '--modules', modules]);
    expect(ran.code).toBe(0);
    expect(hasFirstTask(dir)).toBe(false);
  });

  it('is left alone by a second guided init, a plain init and update, which ask nothing', async () => {
    const { dir } = fixtureCopy('ts-app');
    await guided(dir, ['a game', 'reasons', true]);
    writeFiles(dir, { [FIRST_TASK_FILE]: 'My own notes.\n' });
    const before = projectText(dir);
    for (const run of [
      () => guided(dir, []),
      () => runInit(dir, ['--yes']),
      () => runUpdate(dir, ['--yes']),
    ]) {
      const ran = await run();
      expect([ran.code, ran.asked]).toEqual([0, []]);
    }
    expect(projectText(dir)).toBe(before);
  });

  it('is still added when a plain init came first, whose preset is then not asked again', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, ['--yes', '--preset', 'small']);
    const ran = await guided(dir, ['a game', true]);
    expect([ran.code, ran.asked]).toEqual([0, [BUILDING, 'Write these files?']]);
    expect(configOf(dir)).toMatchObject({ preset: 'small', modules: { add: ['first-task'] } });
    expect(ran.stdout.endsWith(CLOSING)).toBe(true);
  });

  it('stays after uninstall once anything in it changed', async () => {
    const { dir } = fixtureCopy('ts-app');
    await guided(dir, ['a game', 'reasons', true]);
    const notes = `${textOf(dir, FIRST_TASK_FILE)}\nMine.\n`;
    writeFiles(dir, { [FIRST_TASK_FILE]: notes });
    expect((await runUninstall(dir, ['--yes', '--force'])).code).toBe(2);
    expect(textOf(dir, FIRST_TASK_FILE)).toBe(notes);
  });
});
