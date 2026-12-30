import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import {
  MAX_TYPED_AND_SLEPT,
  type Played,
  playTape,
  PROMPT,
  rowsOf,
  SCREEN,
  typedAndSlept,
} from './tape-player.js';

let playing: Promise<Played> | undefined;

// The tape plays once, in whichever test asks first; each check reads what that run printed.
function played(): Promise<Played> {
  playing ??= playTape('doctor-audit', []);
  return playing;
}

describe('doctor-audit.tape shows an import found and fixed in a project without the kit', () => {
  it('holds each screen, from one clear to the next, to 22 rows, long lines wrapped', async () => {
    const { screens, typed } = await played();
    expect(screens).toHaveLength(2);
    for (const screen of screens) {
      const shown = screen.map((row) => row.text).join('\n');
      expect(rowsOf(screen), shown).toBeLessThanOrEqual(SCREEN.rows);
    }
    expect(typed.filter((line) => `${PROMPT}${line}`.length > SCREEN.columns)).toEqual([]);
  });

  it('waits each time for one line, the last its command prints, and for no typed text', async () => {
    const { waits, typed } = await played();
    expect(waits).toHaveLength(3);
    for (const wait of waits) {
      const pattern = new RegExp(wait.pattern, 'u');
      const printed = wait.after.flatMap((ran) => ran.lines);
      expect(
        printed.filter((line) => pattern.test(line)),
        wait.pattern,
      ).toEqual([printed.at(-1)]);
      expect(typed.filter((line) => pattern.test(line))).toEqual([]);
    }
  });

  it('finds the folder at its line, then nothing to correct, and leaves only the CLAUDE.md it typed', async () => {
    const { runs } = await played();
    const [found, fixed, ...more] = runs.filter(({ command }) => command === `${BRAND.binName} doctor`);
    expect(more).toEqual([]);
    expect([found?.code, fixed?.code]).toEqual([0, 0]);
    expect(
      found?.lines.filter((line) => line.startsWith('CLAUDE.md:1: @docs/adr names a folder')),
    ).toHaveLength(1);
    expect(fixed?.lines.at(-1)).toContain('Found 0 errors, 0 warnings');
    expect(runs.at(-1)?.lines).toEqual(['?? CLAUDE.md']);
  });

  it('types and sleeps for at most 18 s, so the GIF stays within the 20 s cap', () => {
    expect(typedAndSlept('doctor-audit')).toBeLessThanOrEqual(MAX_TYPED_AND_SLEPT);
  });
});
