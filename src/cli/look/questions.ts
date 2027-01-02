import type { ReadStream, WriteStream } from 'node:tty';
import { CANCEL_SYMBOL, getRows, SelectPrompt, type State, TextPrompt } from '@clack/core';
import type { Choice, Prompter } from '../prompts.js';
import { withKeyboard } from './keyboard.js';
import { beside, cut, fold, indented, toned } from './lines.js';
import { inRole, MARGIN, type Theme, within } from './theme.js';

/** Where a question is read and written. */
export interface Streams {
  readonly input: ReadStream;
  readonly output: WriteStream;
}

interface Question {
  readonly theme: Theme;
  readonly streams: Streams;
  readonly message: string;
}

/** What stands under an open question: the lines to answer in, and the answer that Enter takes. */
interface Open {
  readonly open: readonly string[];
  readonly picked?: string | undefined;
}

const UNICODE_LIST = { bar: '│', step: '◆', on: '●', off: '○', end: '└' };
const ASCII_LIST: typeof UNICODE_LIST = { bar: '', step: '*', on: '>', off: ' ', end: '-' };

/** What stands around the answers of a question: an empty line, the question, the end and the cursor's line. */
const LINES_AROUND = 5;
const FEWEST_ANSWERS = 3;
/** Where the words of an answer begin, beside its sign. */
const SIGN_COLUMN = 2;

/**
 * Asks on a terminal in the colours of the theme; `@clack/core` reads the keys and keeps the cursor in place.
 * Call it only when stdin is a TTY: with another stdin a question ends as cancelled (reference §7.1).
 */
export function questionsIn(
  theme: Theme,
  streams: Streams = { input: process.stdin, output: process.stdout },
): Prompter {
  return {
    select: (message, choices, initial) => select({ theme, streams, message }, choices, initial),
    confirm: (message, initial) => confirm({ theme, streams, message }, initial),
    text: (message) => text({ theme, streams, message }),
  };
}

async function select<Value extends string>(
  question: Question,
  choices: readonly Choice<Value>[],
  initialValue: Value,
): Promise<Value | undefined> {
  const { theme, streams } = question;
  const around = LINES_AROUND + Math.max(0, ...choices.map((choice) => aboutLines(theme, choice).length));
  return withKeyboard(streams.input, 'keys', async (input) => {
    const prompt = new SelectPrompt<Choice<Value>>({
      input,
      output: streams.output,
      options: [...choices],
      initialValue,
      render() {
        const picked = choices[this.cursor];
        const shown = nearCursor(choices, this.cursor, getRows(streams.output) - around);
        const open = shown.flatMap((choice) =>
          choice === picked
            ? [...answerLines(theme, choice, true), ...aboutLines(theme, choice)]
            : answerLines(theme, choice, false),
        );
        return drawn(question, this.state, { open, picked: picked?.label }, picked?.label);
      },
    });
    prompt.on('key', (key) => {
      const named = choices.findIndex(({ label }) => key !== undefined && isNamedBy(key, label));
      if (named === -1) return;
      prompt.cursor = named;
      prompt.value = choices[named]?.value;
    });
    return answered(await prompt.prompt());
  });
}

const ANSWER_OF_KEY: Readonly<Record<string, RegExp>> = { y: /^Yes\b/, n: /^No\b/ };

// The letter only moves the mark, and Enter alone decides.
function isNamedBy(key: string, label: string): boolean {
  return ANSWER_OF_KEY[key.toLowerCase()]?.test(label) === true;
}

async function confirm(question: Question, initial: boolean): Promise<boolean | undefined> {
  const choices = [
    { value: 'yes', label: 'Yes' },
    { value: 'no', label: 'No' },
  ] as const;
  const answer = await select(question, choices, initial ? 'yes' : 'no');
  return answer === undefined ? undefined : answer === 'yes';
}

async function text(question: Question): Promise<string | undefined> {
  return withKeyboard(question.streams.input, 'text', async (input) => {
    const prompt = new TextPrompt({
      input,
      output: question.streams.output,
      defaultValue: '',
      render() {
        return drawn(question, this.state, { open: [this.userInputWithCursor] }, this.userInput);
      },
    });
    return answered(await prompt.prompt());
  });
}

function answered<Value>(answer: Value | typeof CANCEL_SYMBOL | undefined): Value | undefined {
  return answer === CANCEL_SYMBOL ? undefined : answer;
}

// A screen reader may skip the mark of the picked answer, so the last row says it too. It stays one row, which the
// list counts on. The label of a size has its name first and then, after two spaces, what it holds.
function enterLine(theme: Theme, sign: string, picked: string | undefined): string[] {
  const end = inRole(theme, 'accent', sign);
  if (picked === undefined) return [end];
  const [name = ''] = picked.split('  ');
  return beside(end, MARGIN, [inRole(theme, 'quiet', cut(theme, `Enter takes: ${name}`))]);
}

/** A question with the lines to answer in while it is open, and with the answer once it is given. */
function drawn({ theme, message }: Question, state: State, { open, picked }: Open, given = ''): string {
  const signs = theme.unicode ? UNICODE_LIST : ASCII_LIST;
  const isOpen = state === 'initial' || state === 'active';
  const quietBar = inRole(theme, 'quiet', signs.bar);
  const bar = isOpen ? inRole(theme, 'accent', signs.bar) : quietBar;
  const [first = '', ...rest] = fold(theme, toned('strong', message));
  const answer = state === 'submit' ? fold(theme, toned('quiet', given)) : [];
  return [
    quietBar,
    ...beside(inRole(theme, 'accent', signs.step), MARGIN, [first]),
    ...[...rest, ...(isOpen ? open : answer)].flatMap((line) => beside(bar, MARGIN, [line])),
    ...(isOpen ? enterLine(theme, signs.end, picked) : []),
    '',
  ].join('\n');
}

function answerLines(
  theme: Theme,
  { label, hint }: Omit<Choice<string>, 'value'>,
  picked: boolean,
): string[] {
  const signs = theme.unicode ? UNICODE_LIST : ASCII_LIST;
  const words = hint === undefined ? label : `${label} (${hint})`;
  return beside(
    inRole(theme, picked ? 'command' : 'quiet', picked ? signs.on : signs.off),
    SIGN_COLUMN,
    fold(within(theme, theme.width - SIGN_COLUMN), picked ? words : toned('quiet', words)),
  );
}

function aboutLines(theme: Theme, { about }: Pick<Choice<string>, 'about'>): string[] {
  if (about === undefined) return [];
  return indented(fold(within(theme, theme.width - SIGN_COLUMN), toned('quiet', about)), SIGN_COLUMN);
}

// A list longer than the window would scroll away under the cursor, so only the answers near it are drawn.
function nearCursor<Item>(items: readonly Item[], cursor: number, room: number): readonly Item[] {
  const count = Math.max(FEWEST_ANSWERS, room);
  const last = Math.max(0, items.length - count);
  const first = Math.min(last, Math.max(0, cursor - Math.floor(count / 2)));
  return items.slice(first, first + count);
}
