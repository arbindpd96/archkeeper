import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { pathToFileURL } from 'node:url';
import type { TextPrompt } from '@clack/core';
import { describe, expect, it } from 'vitest';
import { onlyAskedPrompts } from '../scripts/trim-prompts.mjs';
import { questionsIn } from '../src/cli/look/questions.js';
import type { Prompter } from '../src/cli/prompts.js';
import { bundled } from './bundle-helpers.js';
import { REPO_ROOT, tempDir } from './helpers.js';
import { asked, CTRL_C, DOWN, ENTER, pause } from './question-helpers.js';

const LIBRARY = path.join(REPO_ROOT, 'node_modules/@clack/core/dist/index.mjs');
const ESCAPE_KEY = '\u001B';
const SIZES = [
  { value: 'small', label: 'small', hint: 'notes and guards' },
  { value: 'medium', label: 'medium', about: 'small and decisions' },
  { value: 'full', label: 'full' },
] as const;

const select = (ask: Prompter): Promise<unknown> => ask.select('How much?', SIZES, 'small');
const confirm = (ask: Prompter): Promise<unknown> => ask.confirm('Go on?', true);
const text = (ask: Prompter): Promise<unknown> => ask.text('Which folder?');

/** Everything a question writes for some keys, and its answer. */
async function played(
  questions: typeof questionsIn,
  ask: (prompter: Prompter) => Promise<unknown>,
  keys: readonly string[],
): Promise<readonly [written: string, answer: unknown]> {
  const window = asked({ questions });
  const answer = ask(window.ask);
  await window.drawn();
  for (const key of keys) {
    window.press(key);
    await pause();
  }
  return [window.written(), await answer];
}

describe('the questions that the CLI bundles', () => {
  it.each([
    ['a list', select, [DOWN, DOWN, DOWN, ENTER], 'small'],
    ['a list where letters are typed', select, ['j', 'k', 'x', ENTER], 'small'],
    ['a list that is left', select, [DOWN, CTRL_C], undefined],
    ['a yes or no', confirm, ['n', ENTER], false],
    ['a yes or no that is left with Escape', confirm, [ESCAPE_KEY], undefined],
    ['a text', text, ['a', 'b', '\u007F', 'c', ENTER], 'ac'],
    ['an empty text', text, [ENTER], ''],
  ] as const)('draw and answer %s as with the whole library', async (_name, ask, keys, expected) => {
    const file = await bundled(path.join(REPO_ROOT, 'src/cli/look/questions.ts'), onlyAskedPrompts());
    const small = (await import(pathToFileURL(file).href)) as { questionsIn: typeof questionsIn };
    const whole = await played(questionsIn, ask, keys);
    expect(whole[1]).toBe(expected);
    expect(await played(small.questionsIn, ask, keys)).toEqual(whole);
  });

  it('hold no word of a date, and stop at a question that would check its answer', async () => {
    const entry = path.join(tempDir(), 'entry.mjs');
    writeFileSync(entry, `export { TextPrompt } from ${JSON.stringify(LIBRARY)};\n`);
    const file = await bundled(entry, onlyAskedPrompts());
    expect(readFileSync(LIBRARY, 'utf8')).toMatch(/"January"/);
    expect(readFileSync(file, 'utf8')).not.toMatch(/January|valid date|~standard/);
    const small = (await import(pathToFileURL(file).href)) as { TextPrompt: typeof TextPrompt };
    const streams = { input: new PassThrough(), output: new PassThrough() };
    const prompt = new small.TextPrompt({ ...streams, render: () => '', validate: () => 'no' });
    const key = { name: 'return' };
    const typed = prompt as unknown as { onKeypress: (text: string, key: object) => Promise<void> };
    await expect(typed.onKeypress('\r', key)).rejects.toThrow('asks without validate');
  });

  it('fail the build when the library has a line more', async () => {
    const folder = path.join(tempDir(), 'node_modules/@clack/core/dist');
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      path.join(folder, 'index.mjs'),
      `${readFileSync(LIBRARY, 'utf8')}\nexport const added = 1;\n`,
    );
    const build = bundled(path.join(folder, 'index.mjs'), onlyAskedPrompts());
    await expect(build).rejects.toThrow('dist/index.mjs has changed: read it again');
  });
});
