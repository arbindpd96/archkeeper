import { PassThrough } from 'node:stream';
import type { ReadStream, WriteStream } from 'node:tty';
import { describe, expect, it } from 'vitest';
import { columnsOf } from '../src/cli/look/lines.js';
import { questionsIn } from '../src/cli/look/questions.js';
import type { Prompter } from '../src/cli/prompts.js';
import { colourTheme, ESCAPE, shownLines, tagged } from './look-helpers.js';

const DOWN = `${ESCAPE}[B`;
const ENTER = '\r';
const CTRL_C = '\u0003';

const SIZES = [
  { value: 'small', label: 'small', hint: 'notes and guards' },
  { value: 'medium', label: 'medium', hint: 'small and decisions' },
  { value: 'full', label: 'full' },
] as const;

interface Asked {
  readonly ask: Prompter;
  readonly press: (...keys: string[]) => void;
  readonly written: () => string;
}

function asked({ columns = 80, rows = 24 } = {}): Asked {
  const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => undefined });
  const output = Object.assign(new PassThrough(), { columns, rows });
  const chunks: string[] = [];
  output.on('data', (chunk: Buffer) => chunks.push(chunk.toString()));
  const streams = { input: input as unknown as ReadStream, output: output as unknown as WriteStream };
  return {
    ask: questionsIn(colourTheme(columns), streams),
    press: (...keys) => {
      for (const key of keys) input.write(key);
    },
    written: () => chunks.join(''),
  };
}

describe('a select question', () => {
  it('looks like the rest of the kit', async () => {
    const { ask, press, written } = asked();
    const answer = ask.select('How much would you like?', SIZES, 'medium');
    const first = tagged(written());
    press(ENTER);
    await answer;

    expect(first).toContain(
      [
        '‹grey›│‹/›',
        '‹teal›◆‹/›  ‹bold›How much would you like?‹/›',
        '‹teal›│‹/›  ‹grey›○‹/› ‹grey›small (notes and guards)‹/›',
        '‹teal›│‹/›  ‹bold teal›●‹/› medium (small and decisions)',
        '‹teal›│‹/›  ‹grey›○‹/› ‹grey›full‹/›',
        '‹teal›└‹/›',
      ].join('\n'),
    );
  });

  it('gives the answer that is picked', async () => {
    const { ask, press } = asked();
    const answer = ask.select('How much?', SIZES, 'medium');
    press(DOWN, ENTER);

    await expect(answer).resolves.toBe('full');
  });

  it('gives nothing after Ctrl+C', async () => {
    const { ask, press } = asked();
    const answer = ask.select('How much?', SIZES, 'medium');
    press(CTRL_C);

    await expect(answer).resolves.toBeUndefined();
  });

  it('draws only the answers near the cursor in a low window', async () => {
    const choices = Array.from({ length: 21 }, (_, i) => ({
      value: `p${String(i)}`,
      label: `part ${String(i)}.`,
    }));
    const { ask, press, written } = asked({ rows: 12 });
    const answer = ask.select('Which part?', choices, 'p10');
    const first = written();
    press(ENTER);

    await expect(answer).resolves.toBe('p10');
    expect(first).toContain('part 10.');
    expect(first).not.toContain('part 0.');
    expect(shownLines(first).length).toBeLessThanOrEqual(12);
  });

  it('says what an answer is about only while the cursor is on it', async () => {
    const parts = [
      { value: 'safety', label: 'safety', hint: 'on', about: 'guards for dangerous commands' },
      { value: 'proof', label: 'proof', hint: 'off', about: 'asks Claude to say what it ran' },
    ] as const;
    const { ask, press, written } = asked();
    const answer = ask.select('Which part?', parts, 'safety');
    const first = tagged(written());
    press(DOWN);
    const second = written().slice(first.length);
    press(ENTER);
    await answer;

    expect(first).toContain(
      [
        '‹teal›│‹/›  ‹bold teal›●‹/› safety (on)',
        '‹teal›│‹/›    ‹grey›guards for dangerous commands‹/›',
        '‹teal›│‹/›  ‹grey›○‹/› ‹grey›proof (off)‹/›',
      ].join('\n'),
    );
    expect(first).not.toContain('asks Claude');
    expect(written()).toContain('asks Claude to say what it ran');
    expect(second).not.toContain('guards for');
  });

  it('stays inside a narrow window', async () => {
    const { ask, press, written } = asked({ columns: 40 });
    const long = { value: 'a', label: 'a long answer that needs more than one line here' };
    const answer = ask.select('A long question that needs more than one line here?', [long], 'a');
    const first = written();
    press(ENTER);
    await answer;

    expect(Math.max(...shownLines(first).map(columnsOf))).toBeLessThanOrEqual(40);
  });
});

describe('a yes or no question', () => {
  it.each([
    ['Enter', [ENTER], false],
    ['an arrow and Enter', [DOWN, ENTER], true],
    ['y', ['y'], true],
    ['Ctrl+C', [CTRL_C], undefined],
  ])('takes %s', async (_, keys, expected) => {
    const { ask, press } = asked();
    const answer = ask.confirm('Write these files?', false);
    press(...keys);

    await expect(answer).resolves.toBe(expected);
  });
});

describe('a question for a line of text', () => {
  it.each([
    ['what is typed', ['a shop', ENTER], 'a shop'],
    ['an empty line', [ENTER], ''],
    ['nothing after Ctrl+C', [CTRL_C], undefined],
  ])('gives %s', async (_, keys, expected) => {
    const { ask, press } = asked();
    const answer = ask.text('What are you building?');
    press(...keys);

    await expect(answer).resolves.toBe(expected);
  });
});
