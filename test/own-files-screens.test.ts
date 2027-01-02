import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { npxLine } from '../src/core/command-words.js';
import { fixtureCopy, writeFiles } from './helpers.js';
import { type InitRan, runCommand, unfolded } from './init-helpers.js';
import { projectText } from './install-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { project } from './modules-same.js';
import { edit, read } from './update-helpers.js';

const WHY = '.claude/skills/why/SKILL.md';
const OURS = `${WHY}${TEST_BRAND.sidecarSuffix}`;
const LOCAL = '.claude/settings.local.json';
const MINE =
  '---\nname: why\ndescription: My own why.\n---\n\nAsk the three questions that our team always asks.\n';

/** Runs a command as a person who says yes to its one question, or as one it asks nothing. */
const person = (
  dir: string,
  command: string,
  args: string[],
  answers: string[] = ['yes'],
): Promise<InitRan> => runCommand(command, dir, args, { interactive: true, answers });

/** A project with a `why` skill of its own, beside which setup put the kit's. */
async function withOwnWhy(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  writeFiles(dir, { [WHY]: MINE });
  expect((await runCommand('setup', dir, ['--yes'], {})).code).toBe(2);
  expect(existsSync(path.join(dir, OURS))).toBe(true);
  return dir;
}

describe('remove, while our lines in .gitignore keep a file out of git', () => {
  it('says that they are ours and why they stay, and calls nothing changed', async () => {
    const dir = await project('small');
    writeFiles(dir, { [LOCAL]: '{}\n' });
    const ran = await person(dir, 'remove', []);
    const [plan = '', end = ''] = unfolded(ran.stdout).split('Backup:');
    expect(ran.code).toBe(2);
    expect(plan).toContain(
      `Ours our lines in .gitignore stay. They ignore ${LOCAL}, which would show in git status without them. Delete them once you ignore it elsewhere.`,
    );
    expect(plan).toContain('Kept everything you wrote');
    expect(plan).toContain('Removed, except our lines in .gitignore.');
    expect(end).toContain(`They ignore ${LOCAL}`);
    expect(ran.stdout).not.toContain('you changed or added');
  });

  it('keeps them apart from a file the person changed', async () => {
    const dir = await project('medium');
    writeFiles(dir, { [LOCAL]: '{}\n' });
    edit(dir, WHY, (text) => `${text}\nAsk Ada.\n`);
    const said = unfolded((await person(dir, 'remove', [])).stdout);
    expect(said).toContain(`Removed, except 1 file you changed: ${WHY}`);
    expect(said).toContain('Our lines in .gitignore stay too. They ignore');
  });
});

describe('a part that goes, beside a file of the same name that is the person’s own', () => {
  it('takes our unchanged version along, calls nothing changed and leaves nothing to decide', async () => {
    const dir = await withOwnWhy();
    const off = await person(dir, 'parts', ['off', 'knowledge']);
    expect(off.stdout).toContain('knowledge is off. What you wrote stays.');
    expect(off.stdout).not.toContain('you changed');
    expect(off.code).toBe(0);
    expect(existsSync(path.join(dir, OURS))).toBe(false);
    expect(read(dir, WHY)).toBe(MINE);
    const after = await person(dir, 'update', [], []);
    expect([after.code, after.stdout.includes('Up to date. Nothing was written.')]).toEqual([0, true]);
  });

  it('offers our version again when the part comes back', async () => {
    const dir = await withOwnWhy();
    const ours = read(dir, OURS);
    await person(dir, 'parts', ['off', 'knowledge']);
    const on = await person(dir, 'parts', ['on', 'knowledge']);
    expect(on.stdout).toContain('knowledge is on. 1 file waits for your decision.');
    expect([read(dir, OURS), read(dir, WHY)]).toEqual([ours, MINE]);
  });

  it('keeps our version once the person wrote in it', async () => {
    const dir = await withOwnWhy();
    edit(dir, OURS, (text) => `${text}\nAsk Ada.\n`);
    const off = await person(dir, 'parts', ['off', 'knowledge']);
    expect(off.stdout).toContain('knowledge is off. 1 file waits for your decision.');
    expect(off.stdout).not.toContain('you changed');
    expect([off.code, read(dir, OURS).endsWith('Ask Ada.\n')]).toEqual([2, true]);
  });

  it('says that safety is off before anything else, also while a file waits', async () => {
    const dir = await withOwnWhy();
    const off = await person(dir, 'parts', ['off', 'safety']);
    expect(off.stdout).toContain('! safety is off. 1 file waits for your decision.');
    const plain = await person(await project('medium'), 'parts', ['off', 'safety']);
    expect(plain.stdout).toContain('! safety is off. What you wrote stays.');
  });
});

describe('a part that is as the person asks already', () => {
  it.each([
    ['on', 'knowledge', 'medium'],
    ['on', 'proof', 'medium'],
  ])('says that, asks nothing and writes nothing: %s %s', async (word, part, size) => {
    const dir = await project(size);
    const before = projectText(dir);
    const ran = await person(dir, 'parts', [word, part], []);
    expect(ran.stdout).toContain(`${part} is ${word} already. Nothing was written.`);
    expect([ran.code, ran.asked]).toEqual([0, []]);
    const script = await runCommand('parts', dir, [word, part, '--yes'], {});
    expect(script.stdout).toContain(`Nothing to change: ${part} is ${word} already.`);
    expect(projectText(dir)).toBe(before);
  });

  it('says it of a part that is off as well, and of safety without the sign of a success', async () => {
    const dir = await project('medium');
    await person(dir, 'parts', ['off', 'safety']);
    const again = await person(dir, 'parts', ['off', 'safety'], []);
    expect(again.stdout).toContain('! safety is off already. Nothing was written.');
  });
});

it('names the command that undoes setup', async () => {
  const { dir } = fixtureCopy('ts-app');
  const ran = await person(dir, 'setup', ['--preset', 'small'], ['no']);
  expect(ran.stdout).toContain(`${npxLine('remove')} takes it out again`);
});
