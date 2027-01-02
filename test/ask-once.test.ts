import { cpSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { fixtureCopy, tempDir, writeFiles } from './helpers.js';
import { runInit, runModules, runUpdate } from './init-helpers.js';
import { CONFIG, edit } from './update-helpers.js';

const QUESTION = 'Continue, letting the hooks run these commands?';
const APPLY = 'Apply this plan?';
const LATER = { version: '1.1.0', interactive: true };
const COMMAND = '"npm run test"';

/** A project a user cloned, whose config names the stop command, once they said yes to it on this computer. */
async function agreedProject(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  const options = { 'stop-check': { 'checks.stop': ['npm', 'run', 'test'] } };
  writeFiles(dir, { [CONFIG]: `${JSON.stringify({ preset: 'full', options, compose: {} }, null, 2)}\n` });
  const first = await runInit(dir, [], { interactive: true, answers: [true, true] });
  expect([first.code, first.asked]).toEqual([0, [QUESTION, APPLY]]);
  return dir;
}

/** What a run that writes asks first, where the user then says no. */
async function firstQuestion(dir: string, run: typeof runInit): Promise<string | undefined> {
  const { asked, code } = await run(dir, [], { ...LATER, answers: [false] });
  expect(code).toBe(1);
  return asked[0];
}

describe('a run that writes, once the user agreed to the stop command here', () => {
  it.each([
    { name: 'init', run: runInit, args: [], yes: true, question: APPLY },
    { name: 'update', run: runUpdate, args: [], yes: 'yes', question: 'Update these files?' },
    {
      name: 'modules disable',
      run: runModules,
      args: ['disable', 'proof'],
      yes: 'yes',
      question: 'Turn proof off?',
    },
  ] as const)(
    '$name names the command and asks only about the plan',
    async ({ run, args, yes, question }) => {
      const dir = await agreedProject();
      const { code, asked, stderr } = await run(dir, args, { ...LATER, answers: [yes] });
      expect([code, asked]).toEqual([0, [expect.stringContaining(question)]]);
      expect(stderr).toContain(
        `checks.stop in ${CONFIG} runs ${COMMAND} before Claude stops, without asking`,
      );
    },
  );

  it.each([
    [
      'command',
      (dir: string) => {
        edit(dir, CONFIG, (text) => text.replace('"test"', '"build"'));
      },
    ],
    [
      'package.json script',
      (dir: string) => {
        edit(dir, 'package.json', (text) => text.replace(/"test": "[^"]*"/u, '"test": "node other.js"'));
      },
    ],
    [
      '.npmrc',
      (dir: string) => {
        writeFiles(dir, { '.npmrc': 'script-shell=./other\n' });
      },
    ],
    [
      'command for after each edit',
      (dir: string) => {
        edit(dir, CONFIG, (text) =>
          text.replace('"linters": [', '"commands": [["echo", "x"]], "linters": ['),
        );
      },
    ],
  ])('init and update ask again after a changed %s', async (_what, change) => {
    const dir = await agreedProject();
    change(dir);
    expect(await firstQuestion(dir, runInit)).toBe(QUESTION);
    expect(await firstQuestion(dir, runUpdate)).toBe(QUESTION);
  });

  it('init and update ask again in a copy of the folder, as on another computer', async () => {
    const dir = path.join(tempDir(), 'copy');
    cpSync(await agreedProject(), dir, { recursive: true });
    expect(await firstQuestion(dir, runInit)).toBe(QUESTION);
    expect(await firstQuestion(dir, runUpdate)).toBe(QUESTION);
  });

  it('init still asks about tools that git tracks, which no record covers', async () => {
    const dir = await agreedProject();
    const { asked } = await runInit(dir, [], { ...LATER, answers: [false], shipped: ['node_modules'] });
    expect(asked).toEqual([QUESTION]);
  });
});
