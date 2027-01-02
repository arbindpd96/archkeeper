import { PassThrough } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import { setTimeout as sleep } from 'node:timers/promises';
import type { ReadStream } from 'node:tty';

/** How long the keyboard is quiet before a question is drawn, in milliseconds. */
const QUIET_MS = 50;
const ENTER = '\r';
const CTRL_C = '\u0003';
const ESCAPE = '\u001b';
const ARROWS = new RegExp(`^(?:${ESCAPE}[[O][A-D])+$`);
const SINGLE_KEY = new RegExp(`^[yn${ESCAPE}]$`, 'i');

/** What a question is answered with: single keys, or a line of text. */
export type Answering = 'keys' | 'text';

/** Lets a question read only what is meant for it: single keys, or a line of text that Enter ends. */
export async function withKeyboard<Answer>(
  keyboard: ReadStream,
  answering: Answering,
  ask: (keys: PassThrough) => Promise<Answer>,
): Promise<Answer> {
  const keys = new PassThrough();
  const decoder = new StringDecoder('utf8');
  let isOpen = false;
  let lastText = performance.now();
  let before = '';
  const quietIn = (): number => lastText + QUIET_MS - performance.now();
  const onData = (data: Buffer): void => {
    const typed = decoder.write(data);
    const key = meant(typed, { before, answering, isQuiet: quietIn() <= 0 });
    before = typed;
    if (!ARROWS.test(typed)) lastText = performance.now();
    // Ctrl+C before the question still stops: it only ever ends in nothing being done.
    if (isOpen || key === CTRL_C) keys.write(key);
  };
  keyboard.on('data', onData);
  keyboard.setRawMode(true);
  keyboard.resume();
  try {
    for (let wait = quietIn(); wait > 0; wait = quietIn()) await sleep(wait);
    isOpen = true;
    return await ask(keys);
  } finally {
    keyboard.off('data', onData);
    keyboard.setRawMode(false);
    keyboard.pause();
  }
}

interface Moment {
  readonly before: string;
  readonly answering: Answering;
  readonly isQuiet: boolean;
}

/** The part of a chunk from the keyboard that a question may read, which is often nothing. */
function meant(typed: string, { before, answering, isQuiet }: Moment): string {
  if (typed.includes(CTRL_C)) return CTRL_C;
  if (typed === ENTER) return isQuiet ? ENTER : '';
  if (answering === 'text') return typed.replace(/[\r\n]+$/, '').replace(/[\r\n]+/g, ' ');
  // A slow connection may cut an arrow in two behind its escape.
  const isArrow = ARROWS.test(typed) || (before === ESCAPE && ARROWS.test(before + typed));
  return isArrow || SINGLE_KEY.test(typed) ? typed : '';
}
