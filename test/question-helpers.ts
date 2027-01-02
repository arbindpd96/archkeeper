import { PassThrough } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import type { ReadStream, WriteStream } from 'node:tty';
import { vi } from 'vitest';
import { questionsIn } from '../src/cli/look/questions.js';
import type { Prompter } from '../src/cli/prompts.js';
import { colourTheme, ESCAPE } from './look-helpers.js';

export const DOWN = `${ESCAPE}[B`;
export const ENTER = '\r';
export const CTRL_C = '\u0003';

/** A question on streams of a test, which stand for the keyboard and the window. */
export interface Asked {
  readonly ask: Prompter;
  /** Each key comes as a chunk of its own, as from a keyboard. */
  readonly press: (...keys: string[]) => void;
  readonly written: () => string;
  /** Until the question is on the screen and the keyboard has been quiet. */
  readonly drawn: () => Promise<void>;
  /** Whether the keyboard hands over its keys one by one. */
  readonly isRaw: () => boolean;
}

/** Long enough for the keyboard to count as quiet. */
export const pause = (): Promise<void> => sleep(80);

/** Asks in a window of a test; `questions` is another build of the kit's own. */
export function asked({
  columns = 80,
  rows = 24,
  theme = colourTheme(columns),
  questions = questionsIn,
} = {}): Asked {
  let raw = false;
  const setRawMode = (on: boolean): void => {
    raw = on;
  };
  const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode });
  const output = Object.assign(new PassThrough(), { columns, rows });
  const chunks: string[] = [];
  output.on('data', (chunk: Buffer) => chunks.push(chunk.toString()));
  const streams = { input: input as unknown as ReadStream, output: output as unknown as WriteStream };
  const written = (): string => chunks.join('');
  return {
    ask: questions(theme, streams),
    press: (...keys) => {
      for (const key of keys) input.write(key);
    },
    written,
    drawn: async () => {
      await vi.waitUntil(() => /[◆*]/u.test(written()), { interval: 5 });
    },
    isRaw: () => raw,
  };
}
