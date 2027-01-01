import { PassThrough } from 'node:stream';
import type { ReadStream } from 'node:tty';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { gate } from '../src/cli/look/banner.js';
import { fold } from '../src/cli/look/lines.js';
import { building, type Report, type Scene, type Stage } from '../src/cli/look/motion.js';
import { untilKey } from '../src/cli/look/terminal.js';
import type { Theme } from '../src/cli/look/theme.js';
import { colourTheme, plainTheme, shownLines } from './look-helpers.js';

interface FakeKeyboard {
  readonly keyboard: ReadStream;
  readonly press: (key: string) => void;
  /** Whether keys arrive one by one now, and how often that was switched on. */
  readonly raw: { now: boolean; times: number };
}

function fakeKeyboard(): FakeKeyboard {
  const raw = { now: false, times: 0 };
  const stream = new PassThrough();
  const setRawMode = (on: boolean): void => {
    raw.now = on;
    if (on) raw.times += 1;
  };
  const keyboard = Object.assign(stream, { isTTY: true, setRawMode }) as unknown as ReadStream;
  return { keyboard, raw, press: (key) => stream.write(key) };
}

interface Filmed extends FakeKeyboard {
  readonly stage: Stage;
  readonly frames: string[];
  readonly picture: (scene: Scene) => string[];
}

function filmed(theme: Theme, rows = 40): Filmed {
  const fake = fakeKeyboard();
  const frames: string[] = [];
  const stage = { theme, rows, keyboard: fake.keyboard, write: (text: string) => frames.push(text) };
  const picture = ({ building: now, done, label }: Scene): string[] =>
    gate(theme, { title: 'setup', inside: (room) => fold(room, `${String(done)} of 18 ${label}`) }, now);
  return { ...fake, stage, frames, picture };
}

const writeAll = (report: Report): string => {
  for (let done = 1; done <= 18; done += 1) report(done, 'docs/');
  return 'written';
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('building', () => {
  it('draws the work as it goes, drops the keystone and gives back what the work gave', async () => {
    const { stage, frames, picture, raw } = filmed(colourTheme(80));

    const began = performance.now();
    await expect(building(stage, 18, picture, writeAll)).resolves.toBe('written');

    expect(performance.now() - began).toBeGreaterThan(300);
    expect(frames).toHaveLength(1 + 18 + 4 + 1);
    expect(frames.at(-1)).toContain('18 of 18');
    expect(raw).toEqual({ now: false, times: 4 });
    expect(stage.keyboard.listenerCount('data')).toBe(0);
  });

  it('draws each picture over the last one', async () => {
    const { stage, frames, picture } = filmed(colourTheme(80));

    await building(stage, 18, picture, writeAll);

    const [first = '', ...later] = frames;
    const height = shownLines(first).length;
    expect(first.startsWith('\u001b[')).toBe(false);
    for (const frame of later) expect(frame.startsWith(`\u001b[${String(height)}A\u001b[J`)).toBe(true);
  });

  it('ends at once at any key, with the finished picture', async () => {
    const { stage, frames, picture, press, raw } = filmed(colourTheme(80));
    const whole = filmed(colourTheme(80));
    await building(whole.stage, 18, whole.picture, writeAll);

    const running = building(stage, 18, picture, (report) => {
      press(' ');
      return writeAll(report);
    });
    await running;

    expect(frames).toHaveLength(1 + 18 + 1 + 1);
    expect(frames.at(-1)).toBe(whole.frames.at(-1));
    expect(raw).toEqual({ now: false, times: 1 });
  });

  it('ends with the finished picture when the keyboard is a pipe', async () => {
    const { stage, frames, picture } = filmed(colourTheme(80));
    const pipe = new PassThrough() as unknown as ReadStream;

    await expect(building({ ...stage, keyboard: pipe }, 18, picture, writeAll)).resolves.toBe('written');

    expect(frames).toHaveLength(1 + 18 + 1);
  });

  it.each([
    ['alone', '\u0003'],
    ['beside another key', 'a\u0003'],
  ])('gives the keyboard back before it passes Ctrl+C on, %s', async (_, keys) => {
    const { stage, picture, press, raw } = filmed(colourTheme(80));
    const rawAtSignal: boolean[] = [];
    const kill = vi.spyOn(process, 'kill').mockImplementation(() => {
      rawAtSignal.push(raw.now);
      return true;
    });
    press(keys);

    await building(stage, 18, picture, writeAll);

    expect(kill).toHaveBeenCalledExactlyOnceWith(process.pid, 'SIGINT');
    expect(rawAtSignal).toEqual([false]);
  });

  it('leaves the terminal as it was when the work fails', async () => {
    const { stage, frames, picture, raw } = filmed(colourTheme(80));

    const failing = building(stage, 18, picture, (report) => {
      report(4, 'docs/');
      throw new Error('the disk is full');
    });

    await expect(failing).rejects.toThrow('the disk is full');
    expect(raw).toEqual({ now: false, times: 0 });
    expect(frames.join('')).not.toContain('\u001b[?');
    expect(frames.at(-1)?.endsWith('\n')).toBe(true);
  });

  it.each([
    ['a plain theme', plainTheme(80), 40],
    ['a window too low for the picture', colourTheme(80), 10],
  ])('prints only the finished picture in %s', async (_, theme, rows) => {
    const { stage, frames, picture } = filmed(theme, rows);

    await building(stage, 18, picture, writeAll);

    expect(frames).toHaveLength(1);
    expect(frames[0]).toContain('18 of 18');
    expect(frames[0]).not.toContain('\u001b[J');
  });

  it('asks a plain terminal for no key', async () => {
    const { stage, picture, raw } = filmed(plainTheme(80));

    await building(stage, 18, picture, writeAll);

    expect(raw.times).toBe(0);
  });
});

describe('untilKey', () => {
  it('gives the keyboard back when it fails', async () => {
    const { keyboard, raw } = fakeKeyboard();
    const waiting = untilKey(keyboard, 5_000);
    keyboard.emit('error', new Error('gone'));

    await expect(waiting).resolves.toBeUndefined();
    expect(raw.now).toBe(false);
  });
});
