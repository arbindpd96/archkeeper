import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { runModules } from './init-helpers.js';
import {
  folded,
  MAX_TYPED_AND_SLEPT,
  type Played,
  type Player,
  playTape,
  PROMPT,
  ranOf,
  rowsOf,
  SCREEN,
  typedAndSlept,
} from './tape-player.js';

const LIST = new RegExp(
  `^${BRAND.binName} modules \\| grep -vE '\\[a-z\\]-rules\\|agents {2}\\|design-s' \\| fold -s -w (\\d+)$`,
  'u',
);

const shortList: Player = async (dir, [command, width], setup) => {
  const { stdout, code } = await runModules(dir, [], setup);
  const lines = stdout.trimEnd().split('\n');
  const kept = lines.filter((line) => !/[a-z]-rules|agents {2}|design-s/u.test(line));
  return ranOf(
    command,
    kept.flatMap((line) => folded(line, Number(width))),
    { code },
  );
};

let playing: Promise<Played> | undefined;

// The tape plays once, in whichever test asks first; each check reads what that run printed.
function played(): Promise<Played> {
  playing ??= playTape('modules', [[LIST, shortList]]);
  return playing;
}

describe('modules.tape shows the list and a module taken out and brought back, within its frame', () => {
  it('holds each screen, from one clear to the next, to 22 rows, long lines wrapped', async () => {
    const { screens, typed } = await played();
    expect(screens).toHaveLength(4);
    for (const screen of screens) {
      expect(rowsOf(screen), screen.map((row) => row.text).join('\n')).toBeLessThanOrEqual(SCREEN.rows);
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
    const shown = runs.filter(({ command }) => command.startsWith(`${BRAND.binName} modules`));
    expect(shown.map(({ code }) => code)).toEqual([0, 0, 0]);
    const lists = shown.slice(1).map(({ lines }) => lines.find((line) => line.startsWith('Modules: ')));
    expect(lists[0]).not.toContain('knowledge');
    expect(lists[1]).toContain('knowledge');
  });

  it('types and sleeps for at most 18 s, so the GIF stays within the 20 s cap', () => {
    expect(typedAndSlept('modules')).toBeLessThanOrEqual(MAX_TYPED_AND_SLEPT);
  });
});
