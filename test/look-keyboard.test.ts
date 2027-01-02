import { describe, expect, it } from 'vitest';
import type { Prompter } from '../src/cli/prompts.js';
import { ESCAPE } from './look-helpers.js';
import { asked, CTRL_C, DOWN, ENTER, pause } from './question-helpers.js';

const PLAN = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
  { value: 'all', label: 'Show every file' },
] as const;

const QUESTIONS: readonly (readonly [name: string, ask: (prompter: Prompter) => Promise<unknown>])[] = [
  ['a plan that starts at No', (prompter) => prompter.select('Write these files?', PLAN, 'no')],
  ['a plan that starts at Yes', (prompter) => prompter.select('Write these files?', PLAN, 'yes')],
  ['a confirm that starts at No', (prompter) => prompter.confirm('Go on?', false)],
  ['a confirm that starts at Yes', (prompter) => prompter.confirm('Go on?', true)],
];

const TEXTS = [
  `claude${ENTER}`,
  `ls${ENTER}`,
  `npm run build${ENTER}`,
  `git status${ENTER}`,
  `j${ENTER}`,
  `y${ENTER}`,
  `yes${ENTER}`,
  `${DOWN}${ENTER}`,
  'yes',
  'claude\n',
  'y\n',
  `${ENTER}${ENTER}`,
  `${ESCAPE}[200~claude${ENTER}${ESCAPE}[201~`,
  `${ESCAPE}[200~y${ESCAPE}[201~`,
];

const WAITS = 'still waits';

async function outcome(answer: Promise<unknown>): Promise<unknown> {
  return Promise.race([answer, pause().then(() => WAITS)]);
}

describe.concurrent.each(QUESTIONS)('%s', (_, ask) => {
  it.each(TEXTS)('is not answered by %j that came before it', async (text) => {
    const { ask: prompter, press, drawn } = asked();
    press(text);
    const answer = ask(prompter);
    await drawn();

    await expect(outcome(answer)).resolves.toBe(WAITS);
    press(CTRL_C);
    await answer;
  });

  it.each(TEXTS)('is not answered by a paste of %j', async (text) => {
    const { ask: prompter, press, drawn } = asked();
    const answer = ask(prompter);
    await drawn();
    press(text);

    await expect(outcome(answer)).resolves.toBe(WAITS);
    press(CTRL_C);
    await answer;
  });

  it.each(TEXTS)('is not answered by %j when it comes in letter by letter at once', async (text) => {
    const { ask: prompter, press, drawn } = asked();
    const answer = ask(prompter);
    await drawn();
    press('x', ...Array.from(text.replaceAll(DOWN, '')));

    const given = await outcome(answer);
    expect([WAITS, undefined]).toContain(given);
    press(CTRL_C);
    await answer;
  });
});

describe.concurrent('the keys of a question', () => {
  it.each(['h', 'j', 'k', 'l', ' ', '\t', '\n', 'x'])('leaves the mark where it is at %j', async (key) => {
    const { ask, press, drawn } = asked();
    const answer = ask.confirm('Go on?', false);
    await drawn();
    press(key);
    await pause();
    press(ENTER);

    await expect(answer).resolves.toBe(false);
  });

  it.each([
    ['y', false, true],
    ['Y', false, true],
    ['n', true, false],
    ['N', true, false],
  ])('only moves the mark at %s, and Enter decides', async (key, initial, expected) => {
    const { ask, press, drawn } = asked();
    const answer = ask.confirm('Go on?', initial);
    await drawn();
    press(key);

    await expect(outcome(answer)).resolves.toBe(WAITS);
    press(ENTER);
    await expect(answer).resolves.toBe(expected);
  });

  it.each([
    ['in one piece', [DOWN]],
    ['as some terminals send it', [`${ESCAPE}OB`]],
    ['cut in two by a slow connection', [ESCAPE, '[B']],
    ['twice at once, up again', [`${ESCAPE}[B${ESCAPE}[B`, `${ESCAPE}[A`]],
  ])('takes an arrow %s', async (_, keys) => {
    const { ask, press, drawn } = asked();
    const answer = ask.select('Write these files?', PLAN, 'yes');
    await drawn();
    press(...keys);
    await pause();
    press(ENTER);

    await expect(answer).resolves.toBe('no');
  });

  it('stops at Escape', async () => {
    const { ask, press, drawn } = asked();
    const answer = ask.confirm('Go on?', true);
    await drawn();
    press(ESCAPE);

    await expect(answer).resolves.toBeUndefined();
  });

  it('stops at a Ctrl+C that came before the question', async () => {
    const { ask, press } = asked();
    const answer = ask.confirm('Go on?', true);
    press(CTRL_C);

    await expect(answer).resolves.toBeUndefined();
  });

  it('gives the keyboard back', async () => {
    const { ask, press, drawn, isRaw } = asked();
    const answer = ask.confirm('Go on?', true);
    await drawn();
    expect(isRaw()).toBe(true);
    press(ENTER);
    await answer;

    expect(isRaw()).toBe(false);
  });
});

describe('a line of text', () => {
  it('takes a paste as text, and only a separate Enter ends it', async () => {
    const { ask, press, drawn } = asked();
    const answer = ask.text('What are you building?');
    await drawn();
    press(`a shop\r\nfor é${ENTER}`);
    await expect(outcome(answer)).resolves.toBe(WAITS);
    press(ENTER);

    await expect(answer).resolves.toBe('a shop for é');
  });
});
