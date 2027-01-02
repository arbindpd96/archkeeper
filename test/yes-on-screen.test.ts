import { describe, expect, it } from 'vitest';
import { type InitRan, type InitSetup, runCommand } from './init-helpers.js';
import { projectText, withoutFolder } from './install-helpers.js';
import { project } from './modules-same.js';
import { CONFIG, edit, NEXT, read, SETTINGS } from './update-helpers.js';

const WHY = '.claude/skills/why/SKILL.md';
const PERSON: InitSetup = { interactive: true };

/** A command of a person who says yes at once: its words, the first words of its plan, and its last screen. */
interface Case {
  readonly words: readonly [command: string, ...args: string[]];
  readonly plan: string;
  readonly end: string;
  readonly setup?: InitSetup;
}

const CASES: Readonly<Record<string, Case>> = {
  update: { words: ['update'], plan: 'Changed', end: 'start Claude Code again', setup: NEXT },
  'parts off': { words: ['parts', 'off', 'knowledge'], plan: 'Gone', end: 'knowledge is off.' },
  'parts off safety': { words: ['parts', 'off', 'safety'], plan: 'Gone', end: 'safety is off.' },
  remove: { words: ['remove'], plan: 'Gone', end: 'Removed.' },
};

const run = (
  dir: string,
  [command, ...args]: Case['words'],
  setup: InitSetup,
  more: string[] = [],
): Promise<InitRan> => runCommand(command, dir, [...args, '--yes', ...more], setup);

/** The words of a text without its line breaks, which a screen sets elsewhere. */
const words = (text: string): string => text.replaceAll(/\s+/gu, ' ');

describe.each(Object.entries(CASES))('%s --yes at a terminal', (_, { words: typed, plan, end, setup }) => {
  it('asks nothing, and its plan stands there before anything is written', async () => {
    const dir = await project('medium');
    const before = projectText(dir);
    let untouched: string | undefined;
    const onOutput = (text: string): void => {
      if (text.includes(plan)) untouched ??= projectText(dir);
    };
    const ran = await run(dir, typed, { ...setup, ...PERSON, onOutput });
    expect([ran.code, ran.asked]).toEqual([0, []]);
    expect(untouched).toBe(before);
    expect(words(ran.stdout)).toContain(end);
    expect(ran.stdout).toMatch(/\n\n +[+!] .+\n/u);
    expect(ran.stdout).not.toContain('Plan:');
    expect(projectText(dir)).not.toBe(before);
  });

  it('does what a script does, with the same exit code and the same warnings', async () => {
    const [here, there] = [await project('medium'), await project('medium')];
    for (const dir of [here, there]) edit(dir, WHY, (text) => `${text}\nAsk Ada.\n`);
    const person = await run(here, typed, { ...setup, ...PERSON });
    const script = await run(there, typed, { ...setup });
    expect(script.stdout).toContain('Plan:');
    expect(person.code).toBe(script.code);
    expect(person.stderr.replaceAll(here, '')).toBe(script.stderr.replaceAll(there, ''));
    const own = (dir: string): string => projectText(dir).replaceAll(/\d{8}T\d{9}Z-[\da-f]{8}/gu, '');
    expect(own(here)).toBe(own(there));
  });
});

describe('the last step in a folder without git', () => {
  it.each(Object.entries(CASES))('speaks of no commit after %s', async (_, { words: typed, setup }) => {
    const ends = async (git: 'clean' | 'not-a-repo'): Promise<string> =>
      words((await run(await project('medium'), typed, { ...setup, ...PERSON, git })).stdout);
    expect(await ends('clean')).toContain('Commit, then start Claude Code again.');
    const without = await ends('not-a-repo');
    expect(without).toContain(' Start Claude Code again.');
    expect(without).not.toMatch(/commit, then/iu);
  });
});

it('has a person look first where work lay open before, which a commit of everything would take along', async () => {
  const setup = { ...PERSON, git: 'dirty' } as const;
  const ran = await run(await project('medium'), ['parts', 'off', 'knowledge'], setup);
  expect(words(ran.stdout)).toContain('Look at the changes and commit them, then start Claude Code again.');
});

describe('what only --yes changes on a screen', () => {
  it('turns off the guards, and says what that means before it does', async () => {
    const dir = await project('medium');
    let guarded = '';
    const onOutput = (text: string): void => {
      if (text.includes('Then nothing stops')) guarded = read(dir, SETTINGS);
    };
    const ran = await run(dir, ['parts', 'off', 'safety'], { ...PERSON, onOutput });
    expect(guarded).toContain('guard-bash');
    expect(ran.code).toBe(0);
    expect(read(dir, SETTINGS)).not.toContain('guard-bash');
  });

  it('names the parts that a part needs, and turns them on too', async () => {
    const dir = await project('medium', '-knowledge,-feature-memory');
    const before = read(dir, CONFIG);
    const id = 'first-task';
    const person = await run(dir, ['parts', 'on', id], PERSON);
    expect(person.asked).toEqual([]);
    expect(words(person.stdout)).toContain('so this turns on feature-memory too.');
    expect(read(dir, CONFIG)).not.toBe(before);
  });

  it('speaks of --force in remove without a question or a command that comes too late', async () => {
    const dir = await project('medium');
    edit(dir, WHY, (text) => `${text}\nAsk Ada.\n`);
    const ran = await run(dir, ['remove'], PERSON);
    expect(ran.code).toBe(2);
    expect(ran.stdout).toContain('Only --force removes what you changed too.');
    expect(ran.stdout).not.toMatch(/answer No|remove --force/u);
  });

  it('prints no screen with --json, in a pipe, in CI and in a dumb terminal', async () => {
    const plain = (setup: InitSetup, more: string[] = []): Promise<string> =>
      project('medium').then(async (dir) => {
        const { stdout } = await run(dir, ['update'], { ...NEXT, ...setup }, [...more, '--dry-run']);
        return withoutFolder(stdout, dir);
      });
    const pipe = await plain({});
    expect(pipe).toContain('Plan:');
    expect(await plain({ ...PERSON, env: { CI: 'true' } })).toBe(pipe);
    expect(await plain({ ...PERSON, env: { TERM: 'dumb' } })).toBe(pipe);
    expect(await plain(PERSON, ['--json'])).toBe(await plain({}, ['--json']));
  });
});
