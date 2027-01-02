import { describe, expect, it } from 'vitest';
import {
  MAX_TYPED_AND_SLEPT,
  type Played,
  type Player,
  playTape,
  PROMPT,
  ranOf,
  rowLimit,
  rowsOf,
  SCREEN,
  typedAndSlept,
} from './tape-player.js';
import { read } from './update-helpers.js';

const GREP = /^grep -A (\d+) '(\w+)' (\S+)$/u;

const grepAfter: Player = (dir, [command, count, word = '', file = '']) => {
  const lines = read(dir, file).split('\n');
  const at = lines.findIndex((line) => line.includes(word));
  return ranOf(command, lines.slice(at, at + 1 + Number(count)));
};

let playing: Promise<Played> | undefined;

// The tape plays once, in whichever test asks first; each check reads what that run printed.
function played(): Promise<Played> {
  playing ??= playTape('permissions', [[GREP, grepAfter]], { git: 'real' });
  return playing;
}

describe('permissions.tape shows what strict says and writes, within its frame', () => {
  it('holds each screen to the rows of its frame, long lines wrapped', async () => {
    const { screens, typed } = await played();
    expect(screens).toHaveLength(2);
    for (const screen of screens) {
      const shown = screen.map((row) => row.text).join('\n');
      expect(rowsOf(screen), shown).toBeLessThanOrEqual(rowLimit('permissions'));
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

  it('shows what strict asks of everyone, the next steps with the rule for auto mode, and all fifteen ask rules', async () => {
    const { runs } = await played();
    const [setup, , rules] = runs;
    expect(runs.map(({ code }) => code)).toEqual([0, 0, 0]);
    const shown = setup?.lines.join('\n');
    expect(shown).toContain('Strict  for everyone who uses this project');
    expect(shown).toMatch(/\n {3}1 {2}Commit\n/u);
    expect(shown).toContain('{"autoMode":{"soft_deny":');
    expect(rules?.lines.filter((line) => line.includes('Bash('))).toHaveLength(15);
  });

  it('types and sleeps for at most 18 s, so the GIF stays within the 20 s cap', () => {
    expect(typedAndSlept('permissions')).toBeLessThanOrEqual(MAX_TYPED_AND_SLEPT);
  });
});
