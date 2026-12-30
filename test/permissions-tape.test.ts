import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { runInit } from './init-helpers.js';
import {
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
import { read } from './update-helpers.js';

const INIT = new RegExp(`^${BRAND.binName} init --yes --permissions strict \\| tail -n (\\d+)$`, 'u');
const GREP = /^grep -A (\d+) '(\w+)' (\S+)$/u;

// The pipe takes stdout alone, so the warnings on stderr stay on the screen.
const initTail: Player = async (dir, [command, count], setup) => {
  const { stdout, stderr, code } = await runInit(dir, ['--yes', '--permissions', 'strict'], setup);
  const lines = [...stderr.trimEnd().split('\n'), ...stdout.trimEnd().split('\n').slice(-Number(count))];
  return ranOf(command, lines, { code });
};

const grepAfter: Player = (dir, [command, count, word = '', file = '']) => {
  const lines = read(dir, file).split('\n');
  const at = lines.findIndex((line) => line.includes(word));
  return ranOf(command, lines.slice(at, at + 1 + Number(count)));
};

let playing: Promise<Played> | undefined;

// The tape plays once, in whichever test asks first; each check reads what that run printed.
function played(): Promise<Played> {
  playing ??= playTape('permissions', [
    [INIT, initTail],
    [GREP, grepAfter],
  ]);
  return playing;
}

describe('permissions.tape shows what strict says and writes, within its frame', () => {
  it('holds each screen to 22 rows, long lines wrapped', async () => {
    const { screens, typed } = await played();
    expect(screens).toHaveLength(2);
    for (const screen of screens) {
      expect(rowsOf(screen), screen.map((row) => row.text).join('\n')).toBeLessThanOrEqual(SCREEN.rows);
    }
    expect(typed.filter((line) => `${PROMPT}${line}`.length > SCREEN.columns)).toEqual([]);
  });

  it('waits each time for one line its command prints, and for no typed text', async () => {
    const { waits, typed } = await played();
    expect(waits).toHaveLength(2);
    for (const { pattern, after } of waits) {
      const matches = (line: string): boolean => new RegExp(pattern, 'u').test(line);
      expect(after.flatMap(({ lines }) => lines).filter(matches), pattern).toHaveLength(1);
      expect(typed.filter(matches), pattern).toEqual([]);
    }
  });

  it('shows the warning, all Next steps and all fifteen ask rules', async () => {
    const { runs } = await played();
    const [init, , rules] = runs;
    expect(runs.map(({ code }) => code)).toEqual([0, 0, 0]);
    expect(init?.lines.some((line) => line.includes('strict applies to everyone'))).toBe(true);
    expect(init?.lines).toContain('Next steps:');
    expect(rules?.lines.filter((line) => line.includes('Bash('))).toHaveLength(15);
  });

  it('types and sleeps for at most 18 s, so the GIF stays within the 20 s cap', () => {
    expect(typedAndSlept('permissions')).toBeLessThanOrEqual(MAX_TYPED_AND_SLEPT);
  });
});
