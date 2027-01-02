import { describe, expect, it } from 'vitest';
import { columnsOf } from '../src/cli/look/lines.js';
import { plainTheme, shownLines, tagged } from './look-helpers.js';
import { asked, CTRL_C, DOWN, ENTER, pause } from './question-helpers.js';

const SIZES = [
  { value: 'small', label: 'small', hint: 'notes and guards' },
  { value: 'medium', label: 'medium', hint: 'small and decisions' },
  { value: 'full', label: 'full' },
] as const;

describe('a select question', () => {
  it('looks like the rest of the kit', async () => {
    const { ask, press, written, drawn } = asked();
    const answer = ask.select('How much would you like?', SIZES, 'medium');
    await drawn();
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
        '‹teal›└‹/›  ‹grey›Enter takes: medium‹/›',
      ].join('\n'),
    );
  });

  it('has few signs to read out without colour', async () => {
    const { ask, press, written, drawn } = asked({ theme: plainTheme(80) });
    const answer = ask.select('How much would you like?', SIZES, 'medium');
    await drawn();
    const first = shownLines(written()).join('\n');
    press(ENTER);
    await answer;

    expect(first).toContain(
      [
        '*  How much would you like?',
        '     small (notes and guards)',
        '   > medium (small and decisions)',
        '     full',
        '-  Enter takes: medium',
      ].join('\n'),
    );
  });

  it('says in its last row which answer Enter takes, by its name alone, also after a key', async () => {
    const choices = [
      { value: 'no', label: 'No' },
      { value: 'small', label: 'small   the basics: notes, guards, memory' },
    ] as const;
    const { ask, press, written, drawn } = asked();
    const answer = ask.select('Go on?', choices, 'no');
    await drawn();
    const first = written();
    press(DOWN);
    await pause();
    const second = written().slice(first.length);
    press(ENTER);

    await expect(answer).resolves.toBe('small');
    expect(shownLines(first).join('\n')).toMatch(/Enter takes: No$/m);
    expect(shownLines(second).join('\n')).toMatch(/Enter takes: small$/m);
  });

  it('gives the answer that is picked', async () => {
    const { ask, press, drawn } = asked();
    const answer = ask.select('How much?', SIZES, 'medium');
    await drawn();
    press(DOWN, ENTER);

    await expect(answer).resolves.toBe('full');
  });

  it('leaves an empty line between the answer and what comes next', async () => {
    const { ask, press, written, drawn } = asked();
    const answer = ask.select('How much?', SIZES, 'medium');
    await drawn();
    press(ENTER);
    await answer;

    expect(tagged(written())).toMatch(/‹grey›medium‹\/›\n\n[^\n]*$/);
  });

  it('gives nothing after Ctrl+C', async () => {
    const { ask, press, drawn } = asked();
    const answer = ask.select('How much?', SIZES, 'medium');
    await drawn();
    press(CTRL_C);

    await expect(answer).resolves.toBeUndefined();
  });

  it('draws only the answers near the cursor in a low window', async () => {
    const choices = Array.from({ length: 21 }, (_, i) => ({
      value: `p${String(i)}`,
      label: `part ${String(i)}.`,
    }));
    const { ask, press, written, drawn } = asked({ rows: 12 });
    const answer = ask.select('Which part?', choices, 'p10');
    await drawn();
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
    const { ask, press, written, drawn } = asked();
    const answer = ask.select('Which part?', parts, 'safety');
    await drawn();
    const before = written();
    const first = tagged(before);
    press(DOWN);
    await pause();
    const second = written().slice(before.length);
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
    expect(second).toContain('asks Claude to say what it ran');
    expect(second).not.toContain('guards for');
  });

  it('stays inside a narrow window', async () => {
    const { ask, press, written, drawn } = asked({ columns: 40 });
    const long = { value: 'a', label: 'a long answer that needs more than one line here' };
    const answer = ask.select('A long question that needs more than one line here?', [long], 'a');
    await drawn();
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
    ['Ctrl+C', [CTRL_C], undefined],
  ])('takes %s', async (_, keys, expected) => {
    const { ask, press, drawn } = asked();
    const answer = ask.confirm('Write these files?', false);
    await drawn();
    press(...keys);

    await expect(answer).resolves.toBe(expected);
  });
});

describe('a question for a line of text', () => {
  it.each([
    ['what is typed', ['a shop'], 'a shop'],
    ['an empty line', [], ''],
  ])('gives %s', async (_, keys, expected) => {
    const { ask, press, drawn } = asked();
    const answer = ask.text('What are you building?');
    await drawn();
    press(...keys);
    await pause();
    press(ENTER);

    await expect(answer).resolves.toBe(expected);
  });

  it('gives nothing after Ctrl+C', async () => {
    const { ask, press, drawn } = asked();
    const answer = ask.text('What are you building?');
    await drawn();
    press(CTRL_C);

    await expect(answer).resolves.toBeUndefined();
  });
});
