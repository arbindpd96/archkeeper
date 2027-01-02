import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import {
  MAX_TYPED_AND_SLEPT,
  type Played,
  type Player,
  playTape,
  PROMPT,
  type Ran,
  ranOf,
  rowLimit,
  rowsOf,
  SCREEN,
  typedAndSlept,
} from './tape-player.js';
import { edit, read } from './update-helpers.js';

const SUBSTITUTE = /^perl -pi -e 's\/([^/]+)\/([^/]*)\/;s\/([^/]+)\/([^/]*)\/' (\S+)$/u;
const DROP_MARKERS = /^perl -ni -e 'print unless \/\^\[<\|=>\]\{7\}\/' (\S+)$/u;
const SHOW_CONFLICT = /^grep -A (\d+) '<<<<<<<' (\S+)$/u;

// perl reads \n in a replacement as a line end, and $1 as JavaScript does.
const substitute: Player = (dir, [command, from1 = '', to1 = '', from2 = '', to2 = '', file = '']) => {
  const line = (text: string): string =>
    text
      .replace(new RegExp(from1, 'u'), to1)
      .replace(new RegExp(from2, 'u'), to2.replaceAll(String.raw`\n`, '\n'));
  edit(dir, file, (text) => text.split('\n').map(line).join('\n'));
  return ranOf(command);
};

const dropMarkers: Player = (dir, [command, file = '']) => {
  edit(dir, file, (text) => text.replace(/^[<|=>]{7}.*\n/gmu, ''));
  return ranOf(command);
};

const showConflict: Player = (dir, [command, count, file = '']) => {
  const lines = read(dir, file).split('\n');
  const from = lines.findIndex((line) => line.includes('<<<<<<<'));
  return ranOf(command, from === -1 ? [] : lines.slice(from, from + Number(count) + 1));
};

/** The tape as played, with AGENTS.md once it has. */
interface Merged extends Played {
  readonly agents: string;
}

async function play(): Promise<Merged> {
  const tape = await playTape('update-merge', [
    [SUBSTITUTE, substitute],
    [DROP_MARKERS, dropMarkers],
    [SHOW_CONFLICT, showConflict],
  ]);
  return { ...tape, agents: read(tape.dir, 'AGENTS.md') };
}

let playing: Promise<Merged> | undefined;

// The tape plays once, in whichever test asks first; each check reads what that run printed and left behind.
function played(): Promise<Merged> {
  playing ??= play();
  return playing;
}

async function ran(start: string): Promise<Ran> {
  const found = (await played()).runs.find(({ command }) => command.startsWith(start));
  if (found === undefined) throw new Error(`update-merge.tape never runs ${start}`);
  return found;
}

describe('update-merge.tape shows a merge and a conflict resolved, within its frame', () => {
  it('holds each screen, from one clear to the next, to the rows of its frame, long lines wrapped', async () => {
    const { screens, typed } = await played();
    expect(screens).toHaveLength(4);
    for (const screen of screens) {
      const shown = screen.map((row) => row.text).join('\n');
      expect(rowsOf(screen), shown).toBeLessThanOrEqual(rowLimit('update-merge'));
    }
    expect(typed.filter((line) => `${PROMPT}${line}`.length > SCREEN.columns)).toEqual([]);
  });

  it('waits each time for one line of the screen, which its command prints, and for no typed text', async () => {
    const { screens, waits, typed } = await played();
    expect(waits).toHaveLength(3);
    for (const { pattern, after } of waits) {
      const matches = (line: string): boolean => new RegExp(pattern, 'u').test(line);
      const own = after.flatMap(({ lines }) => lines).filter(matches);
      expect(own, pattern).toHaveLength(1);
      expect(typed.filter(matches), pattern).toEqual([]);
      const shown = screens.map((rows) => rows.filter(({ text }) => matches(text)).length);
      expect(Math.max(...shown), pattern).toBe(1);
    }
  });

  it('merges the first edit, marks the second as a conflict, and finds nothing left once it is resolved', async () => {
    const { agents } = await played();
    const update = await ran(`${BRAND.binName} update --yes`);
    expect(update.code).toBe(2);
    expect(update.lines.join('\n')).toMatch(/Conflict +AGENTS\.md: you and the update changed/u);
    const conflict = await ran('grep');
    expect(conflict.lines[0]).toBe('<<<<<<< yours');
    expect(conflict.lines).toContain('- `README.md`');
    expect(conflict.lines.some((line) => line.startsWith('>>>>>>> '))).toBe(true);
    expect((await ran(`${BRAND.binName} update --check`)).code).toBe(0);
    for (const kept of ['Never copy it.', '\nAsk Ada first.\n', '\n- `README.md`\n']) {
      expect(agents).toContain(kept);
    }
    expect(agents).not.toMatch(/^[<|=>]{7}/mu);
  });

  it('types and sleeps for at most 18 s, so the GIF, with its three runs, stays within the 20 s cap', () => {
    expect(typedAndSlept('update-merge')).toBeLessThanOrEqual(MAX_TYPED_AND_SLEPT);
  });
});
