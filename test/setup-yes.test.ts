import { beforeEach, describe, expect, it } from 'vitest';
import { fixtureCopy, stubEnv, writeFiles } from './helpers.js';
import { type InitRan, type InitSetup, runCommand, runInit, unfolded } from './init-helpers.js';
import { projectText, withoutFolder } from './install-helpers.js';
import { choose } from './relaxed-helpers.js';

const PERSON: InitSetup = { interactive: true };

beforeEach(() => {
  // A coding agent that runs these tests has its mark set, and relaxed is refused there.
  stubEnv('CLAUDECODE', '');
});

// A yes to the stop check holds for one folder only, so its text differs between two copies.
const sameFor = (dir: string): string =>
  projectText(dir).replace(/(=== \S+\/local\/stop-agreed\n)[^=]+/u, '$1<agreed>\n');

/** The same setup with --yes, once at a terminal and once in a pipe, each in its own copy of the project. */
async function both(
  args: readonly string[],
  setup: InitSetup = {},
  prepare: (dir: string) => Promise<unknown> = () => Promise.resolve(),
): Promise<{ person: InitRan; script: InitRan; here: string; there: string }> {
  const [here, there] = [fixtureCopy('ts-app').dir, fixtureCopy('ts-app').dir];
  await prepare(here);
  await prepare(there);
  const person = await runInit(here, ['--yes', ...args], { ...setup, ...PERSON });
  const script = await runInit(there, ['--yes', ...args], setup);
  return { person, script, here, there };
}

describe('setup --yes at a terminal', () => {
  it('asks nothing, and its plan stands there before anything is written', async () => {
    const { dir } = fixtureCopy('ts-app');
    const before = projectText(dir);
    let untouched: string | undefined;
    const onOutput = (text: string): void => {
      if (text.includes('your own lines stay')) untouched ??= projectText(dir);
    };
    const ran = await runInit(dir, ['--yes'], { ...PERSON, onOutput });
    expect([ran.code, ran.asked]).toEqual([0, []]);
    expect(untouched).toBe(before);
    expect(ran.stdout).toContain('ts-app is ready.');
    expect(ran.stdout).toContain('Extras for later');
    expect(ran.stdout).not.toContain('Plan:');
    expect(projectText(dir)).not.toBe(before);
  });

  it('shows what a person sees who answers each question with Enter, but for the size', async () => {
    const [here, there] = [fixtureCopy('ts-app').dir, fixtureCopy('ts-app').dir];
    const yes = await runInit(here, ['--yes', '--preset', 'small'], PERSON);
    const asked = await runInit(there, ['--preset', 'small'], { ...PERSON, answers: [true] });
    expect(yes.stdout).toBe(asked.stdout);
  });

  it.each([
    ['the guards left out', ['--parts=-safety'], 'clean'],
    ['relaxed by name', ['--permissions', 'relaxed'], 'filters'],
  ] as const)('warns as a script does and writes the same, with %s', async (_, args, git) => {
    const { person, script, here, there } = await both(args, { git });
    expect(script.stderr).toContain('Warning:');
    expect(person.asked).toEqual([]);
    expect([person.code, withoutFolder(person.stderr, here)]).toEqual([
      0,
      withoutFolder(script.stderr, there),
    ]);
    expect(sameFor(here)).toBe(sameFor(there));
  });

  it('shows the command of the stop check in a block, where a script gets one line', async () => {
    const line = 'Warning: the stop check will run "npm run test"';
    const { person, script, here, there } = await both(['--preset', 'full', '--stop-check']);
    const others = script.stderr.split('\n').filter((warning) => !warning.startsWith(line));
    expect(script.stderr).toContain(line);
    expect([person.code, person.asked]).toEqual([0, []]);
    expect(withoutFolder(person.stderr, here)).toBe(withoutFolder(others.join('\n'), there));
    expect(person.stdout).toMatch(/without asking you:\n\n +"npm run test"\n[^]*Runs +[^\n]*vitest run/u);
    expect(sameFor(here)).toBe(sameFor(there));
  });

  it.each([
    ['not-a-repo', 'not used here yet; type git init to be able to undo later changes'],
    ['ignored', 'ignores this folder, so it keeps no record of it'],
    ['dirty', 'has changes that are not committed, and cannot tell them from ours'],
    ['unknown', 'could not be checked; our own remove can undo this either way'],
  ] as const)('says in a row of the plan that git is %s, where a script gets a warning', async (git, row) => {
    const { person, script } = await both([], { git });
    expect(script.stderr).toContain('Warning:');
    expect(unfolded(person.stdout)).toContain(`Git ${row}`);
    expect([person.code, person.stderr]).toEqual([0, '']);
  });

  it('says in a row of the plan what strict asks of everyone, where a script gets a warning', async () => {
    const { person, script } = await both(['--permissions', 'strict']);
    expect(script.stderr).toContain('Warning: strict applies to everyone who uses this project');
    expect([person.code, person.stderr]).toEqual([0, '']);
    expect(unfolded(person.stdout)).toContain('Strict for everyone who uses this project: each person needs');
    expect(person.stdout).toMatch(/\b2\.1\.295\b/u);
  });

  it('does not promise that git can undo what happens to a file that is there', async () => {
    const own = (dir: string): Promise<void> => {
      writeFiles(dir, { 'CLAUDE.md': '# Ours\n' });
      return Promise.resolve();
    };
    const { person } = await both([], { git: 'not-a-repo' }, own);
    expect(unfolded(person.stdout)).toContain('Git not used here yet, so only our own remove can undo this');
    expect(person.stderr).toBe('');
  });

  it('says without git that it takes git init and a commit to undo things', async () => {
    const { person } = await both([], { git: 'not-a-repo' });
    expect(unfolded(person.stdout)).toMatch(
      /Start to use git and commit your files, so that you can undo things\s+git init\s/u,
    );
  });

  it('never lets commands run without asking by --yes alone', async () => {
    const relaxed = async (dir: string): Promise<void> => {
      await runInit(dir, ['--yes']);
      choose(dir, 'relaxed', { checkCommands: ['npm run test'] });
    };
    const { person, script, here, there } = await both([], {}, relaxed);
    expect(script.code).toBe(1);
    expect([person.code, person.asked]).toEqual([1, []]);
    expect(projectText(here)).toBe(projectText(there));
  });

  it('shows no plan where nothing is to be written', async () => {
    const { person } = await both([], {}, (dir) => runInit(dir, ['--yes']));
    expect(person.stdout).toContain('Everything is in place already. Nothing was written.');
    expect(person.stdout).not.toContain('Only our own records change');
  });
});

describe('who gets the plain text of setup and check', () => {
  it.each([
    ['CI', { ...PERSON, env: { CI: 'true' } }],
    ['a dumb terminal', { ...PERSON, env: { TERM: 'dumb' } }],
  ] as const)('is whoever runs them in %s, as in a pipe', async (_, setup) => {
    const { dir } = fixtureCopy('ts-app');
    for (const [command, args] of [
      ['setup', ['--yes', '--dry-run']],
      ['check', ['--yes']],
    ] as const) {
      const pipe = await runCommand(command, dir, args, {});
      expect((await runCommand(command, dir, args, setup)).stdout).toBe(pipe.stdout);
      expect((await runCommand(command, dir, args, PERSON)).stdout).not.toBe(pipe.stdout);
    }
  });

  it('is nobody who adds --yes to check at a terminal', async () => {
    const { dir } = fixtureCopy('ts-app');
    const yes = await runCommand('check', dir, ['--yes'], PERSON);
    expect(yes.stdout).toBe((await runCommand('check', dir, [], PERSON)).stdout);
  });
});
