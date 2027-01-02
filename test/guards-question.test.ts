import { describe, expect, it } from 'vitest';
import { type InitSetup, runInit, runModules, runUpdate } from './init-helpers.js';
import { fixtureCopy } from './helpers.js';
import { projectText } from './install-helpers.js';
import { project } from './modules-same.js';
import { CONFIG, configure, edit, NEXT, read, SETTINGS } from './update-helpers.js';

const QUESTION = 'Continue without safety?';
const WARNING = 'leaves out safety';
const OFF = { modules: { remove: ['safety'] } };

const person = (...answers: (string | boolean)[]): InitSetup => ({ interactive: true, answers });

/** A project whose guards its owner turned off, with one question. */
async function withoutGuards(): Promise<string> {
  const dir = await project('medium');
  const off = await runModules(dir, ['off', 'safety'], person('yes'));
  expect([off.code, off.asked.length]).toEqual([0, 1]);
  expect(read(dir, SETTINGS)).not.toContain('guard-bash');
  return dir;
}

describe('guards that are off already', () => {
  it('bring no question and no warning to a later update', async () => {
    const dir = await withoutGuards();
    const ran = await runUpdate(dir, [], { ...NEXT, ...person('yes') });
    expect([ran.code, ran.asked.length, ran.defaults]).toEqual([0, 1, ['yes']]);
    expect(ran.stderr).not.toContain(WARNING);
    expect(read(dir, CONFIG)).toContain('safety');
    expect(read(dir, SETTINGS)).not.toContain('guard-bash');
  });

  it('bring none when another part is turned off, or an ask rule goes', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, ['--yes', '--permissions', 'strict']);
    await runModules(dir, ['off', 'safety'], person('yes'));
    const other = await runModules(dir, ['off', 'proof'], person('yes'));
    expect([other.code, other.asked.length, other.stderr]).toEqual([0, 1, '']);
    edit(dir, CONFIG, (text) => text.replace('"strict"', '"normal"'));
    const update = await runUpdate(dir, [], person('no'));
    expect(update.stdout).toContain('No longer needs your yes here:');
    expect([update.defaults, update.stderr]).toEqual([['no'], '']);
  });
});

describe('a config that came with a pull and costs the guards', () => {
  it.each([
    ['update', (dir: string, setup: InitSetup) => runUpdate(dir, [], setup)],
    ['parts off proof', (dir: string, setup: InitSetup) => runModules(dir, ['off', 'proof'], setup)],
  ])('keeps both questions and the warning for %s, each on No', async (_, run) => {
    const dir = await project('medium');
    configure(dir, OFF);
    const before = projectText(dir);
    const first = await run(dir, person(false));
    expect([first.code, first.asked, first.defaults]).toEqual([1, [QUESTION], [false]]);
    expect(first.stderr).toContain(`modules.remove in ${CONFIG} ${WARNING}`);
    const second = await run(dir, person(true, 'no'));
    expect([second.code, second.asked[0], second.defaults]).toEqual([1, QUESTION, [false, 'no']]);
    expect(projectText(dir)).toBe(before);
  });
});

const TEAM = 'off for everybody once you commit';
const FOR_ALL =
  'this turns off the guards and deny rules for everybody who uses this project, once you commit it';

it('parts off safety says on a screen that it is for everybody, where there is git', async () => {
  const dir = await project('medium');
  const ran = await runModules(dir, ['off', 'safety'], person('no'));
  expect(ran.stdout).toContain(TEAM);
  expect(ran.asked).toEqual(['Turn safety off?']);
  expect(ran.stderr).toBe('');
  for (const git of ['not-a-repo', 'ignored'] as const) {
    const alone = await runModules(dir, ['off', 'safety'], { ...person('no'), git });
    expect(alone.stdout, git).not.toContain(TEAM);
  }
});

it('parts off safety warns a script in words that name no file it never saw', async () => {
  const { stderr } = await runModules(await project('medium'), ['off', 'safety', '--yes']);
  // A guard file that somebody changed stays, but nothing runs it, so the sentence must promise nothing more.
  expect(stderr).toMatch(new RegExp(`${FOR_ALL}\\.?\\n`, 'u'));
  expect(stderr).not.toContain('modules.remove');
});

it('parts off safety keeps every file after its one No, also when every file was shown first', async () => {
  const dir = await project('medium');
  const before = projectText(dir);
  const ran = await runModules(dir, ['off', 'safety'], person('every', 'no'));
  // The second question has two answers only, which the tests' prompter reads as a yes or a no.
  expect([ran.code, ran.defaults]).toEqual([1, ['no', false]]);
  expect(projectText(dir)).toBe(before);
});
