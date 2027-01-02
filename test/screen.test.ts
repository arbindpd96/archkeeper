import { describe, expect, it } from 'vitest';
import type { Asking } from '../src/cli/asking.js';
import type { GlobalFlags, Session } from '../src/cli/context.js';
import type { Prompter } from '../src/cli/prompts.js';
import { agreesToPlan, screenFor, tell } from '../src/cli/screen.js';
import { terminal } from './look-helpers.js';

const sessionWith = (flags: GlobalFlags, changed: Parameters<typeof terminal>[0] = {}) =>
  ({ context: { terminal: terminal(changed) }, flags: () => flags }) as unknown as Session;

describe('who gets a screen', () => {
  it('is a person at a terminal', () => {
    expect(screenFor(sessionWith({}))).toMatchObject({ depth: 24, unicode: true });
  });

  it('is a person who says --yes too, in the same look', () => {
    expect(screenFor(sessionWith({ yes: true }))).toEqual(screenFor(sessionWith({})));
  });

  it.each([
    ['--json', { json: true }, {}],
    ['a dumb terminal', { yes: true }, { env: { TERM: 'dumb' } }],
    ['a pipe', { yes: true }, { isScreen: false }],
    ['CI', { yes: true }, { env: { CI: 'true' } }],
  ])('is not a script with %s', (_, flags, changed) => {
    expect(screenFor(sessionWith(flags, changed))).toBeUndefined();
  });

  it.each([
    ['a page to a person', {}, {}, 'the page'],
    ['its lines to a pipe', {}, { isScreen: false }, 'one\ntwo\n'],
    ['nothing beside --json', { json: true }, {}, ''],
  ])('gets %s', (_, flags, changed, expected) => {
    const printed: string[] = [];
    const session = sessionWith(flags, changed);
    Object.assign(session.context, { output: { stdout: (text: string) => printed.push(text) } });
    tell(session, { lines: ['one', 'two'], page: () => 'the page' });
    tell(sessionWith({}, { isScreen: false }), { page: () => 'for a person only' });
    expect(printed.join('')).toBe(expected);
  });
});

function askingWith(
  answers: (string | undefined)[],
  interactive = true,
): { asking: Asking; asked: string[][] } {
  const asked: string[][] = [];
  const prompter = {
    select: (_: string, choices: readonly { label: string }[], initial: string) => {
      asked.push([...choices.map(({ label }) => label), initial]);
      return Promise.resolve(answers.shift());
    },
  } as unknown as Prompter;
  const asking = { interactive, yes: false, json: false, prompter } as unknown as Asking;
  return { asking, asked };
}

describe('the question under a plan', () => {
  const question = { command: 'update', question: 'Update these files?', everyFile: () => ['a.md'] };
  const silent = (): void => undefined;

  it.each([
    ['yes', true],
    ['no', false],
    [undefined, false],
  ])('takes %s as %s', async (answer, agrees) => {
    const { asking, asked } = askingWith([answer]);
    expect(await agreesToPlan(asking, silent, question)).toBe(agrees);
    expect(asked).toEqual([['Yes', 'No', 'Show every file', 'yes']]);
  });

  it('puts No first and picks it before something is removed', async () => {
    const { asking, asked } = askingWith(['no']);
    await agreesToPlan(asking, silent, { ...question, careful: true });
    expect(asked).toEqual([['No', 'Yes', 'Show every file', 'no']]);
  });

  it('gives the two answers in words of their own, also after every file', async () => {
    const { asking, asked } = askingWith(['every', 'no']);
    const words = { no: 'No, keep it', yes: 'Yes, drop it' };
    expect(await agreesToPlan(asking, silent, { ...question, careful: true, words })).toBe(false);
    expect(asked).toEqual([
      ['No, keep it', 'Yes, drop it', 'Show every file', 'no'],
      ['No, keep it', 'Yes, drop it', 'no'],
    ]);
  });

  it('shows every file and then asks again', async () => {
    const shown: string[] = [];
    const { asking, asked } = askingWith(['every', 'yes']);
    expect(await agreesToPlan(asking, (text) => shown.push(text), question)).toBe(true);
    expect(shown).toEqual(['   a.md\n']);
    expect(asked[1]).toEqual(['Yes', 'No', 'yes']);
  });

  it('is an error where nobody can answer', async () => {
    const { asking, asked } = askingWith([], false);
    await expect(agreesToPlan(asking, silent, question)).rejects.toThrow('needs a yes to write');
    expect(asked).toEqual([]);
  });
});
