import { describe, expect, it } from 'vitest';
import { npxLine } from '../src/core/command-words.js';
import {
  MAX_TYPED_AND_SLEPT,
  type Played,
  playTape,
  PROMPT,
  rowLimit,
  rowsOf,
  SCREEN,
  typedAndSlept,
} from './tape-player.js';

let playing: Promise<Played> | undefined;

// The tape plays once, in whichever test asks first; each check reads what that run printed.
function played(): Promise<Played> {
  playing ??= playTape('parts', []);
  return playing;
}

describe('parts.tape shows the list and a part taken out and brought back, within its frame', () => {
  it('holds each screen, from one clear to the next, to the rows of its frame, long lines wrapped', async () => {
    const { screens, typed } = await played();
    expect(screens).toHaveLength(4);
    for (const screen of screens) {
      expect(rowsOf(screen), screen.map((row) => row.text).join('\n')).toBeLessThanOrEqual(rowLimit('parts'));
    }
    expect(typed.filter((line) => `${PROMPT}${line}`.length > SCREEN.columns)).toEqual([]);
  });

  it('waits each time for one line its command prints, and for no typed text', async () => {
    const { waits, typed } = await played();
    expect(waits).toHaveLength(4);
    for (const { pattern, after } of waits) {
      const matches = (line: string): boolean => new RegExp(pattern, 'u').test(line);
      expect(after.flatMap(({ lines }) => lines).filter(matches), pattern).toHaveLength(1);
      expect(typed.filter(matches), pattern).toEqual([]);
    }
  });

  it('takes knowledge out and brings it back, each run exiting 0', async () => {
    const { runs } = await played();
    const shown = runs.filter(({ command }) => command.startsWith(npxLine('parts')));
    expect(shown.map(({ code }) => code)).toEqual([0, 0, 0]);
    const ends = shown.slice(1).map(({ lines }) => lines.find((line) => /^ +\+ /u.test(line)));
    expect(ends).toEqual(['   + knowledge is off. What you wrote stays.', '   + knowledge is on.']);
  });

  it('types and sleeps for at most 18 s, so the GIF stays within the 20 s cap', () => {
    expect(typedAndSlept('parts')).toBeLessThanOrEqual(MAX_TYPED_AND_SLEPT);
  });
});
