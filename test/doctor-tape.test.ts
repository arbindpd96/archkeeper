import { describe, expect, it } from 'vitest';
import type { Programs } from '../src/cli/doctor-programs.js';
import { BRAND } from '../src/core/brand.js';
import { calmPrograms } from './doctor-install-helpers.js';
import {
  MAX_TYPED_AND_SLEPT,
  type Played,
  playTape,
  PROMPT,
  type Ran,
  ranOf,
  rowsOf,
  SCREEN,
  typedAndSlept,
} from './tape-player.js';
import { edit } from './update-helpers.js';

function echoOnto(dir: string, [command, text = '', file = '']: RegExpExecArray): Ran {
  edit(dir, file, (before) => `${before}${text}\n`);
  return ranOf(command);
}

// The CI renderer has a supported Node.js on PATH and no claude.
const programs: Programs = {
  ...calmPrograms(),
  version: (name) => (name === 'node' ? '24.4.1' : { without: 'none' }),
};

let playing: Promise<Played> | undefined;

// The tape plays once, in whichever test asks first; each check reads what that run printed.
function played(): Promise<Played> {
  playing ??= playTape('doctor', [[/^echo '([^']*)' >> (\S+)$/u, echoOnto]], { programs });
  return playing;
}

async function doctorRuns(): Promise<readonly Ran[]> {
  return (await played()).runs.filter((ran) => ran.command === `${BRAND.binName} doctor`);
}

describe('doctor.tape shows a broken memory file found and fixed, within its frame (#42)', () => {
  it('holds each screen, from one clear to the next, to 22 rows, long lines wrapped', async () => {
    const { screens, typed } = await played();
    expect(screens).toHaveLength(3);
    for (const screen of screens) {
      const shown = screen.map((row) => row.text).join('\n');
      expect(rowsOf(screen), shown).toBeLessThanOrEqual(SCREEN.rows);
    }
    expect(typed.filter((line) => `${PROMPT}${line}`.length > SCREEN.columns)).toEqual([]);
  });

  it('waits each time for one line, the last its command prints, and for no typed text', async () => {
    const { runs, waits, typed } = await played();
    const printed = runs.flatMap((ran) => ran.lines);
    expect(waits).toHaveLength(3);
    for (const wait of waits) {
      const pattern = new RegExp(wait.pattern, 'u');
      const matching = printed.filter((line) => pattern.test(line));
      expect(matching, wait.pattern).toHaveLength(1);
      expect(wait.after.at(-1)?.lines.at(-1), wait.pattern).toBe(matching[0]);
      expect(matching[0]?.length).toBeLessThanOrEqual(SCREEN.columns);
      expect(
        typed.filter((line) => pattern.test(line)),
        wait.pattern,
      ).toEqual([]);
    }
  });

  it('runs doctor, which names the broken import and exits 1, then exits 0 with no error or warning', async () => {
    const [broken, fixed, ...more] = await doctorRuns();
    expect(more).toEqual([]);
    expect([broken?.code, fixed?.code]).toEqual([1, 0]);
    const found = broken?.lines.filter((line) => /^CLAUDE\.md:\d+: @docs\/style-guide\.md /u.test(line));
    expect(found).toHaveLength(1);
    expect(broken?.lines.at(-1)).toMatch(
      /^Found 1 error, 0 warnings, 2 notes\. Memory files score 80 of 100; fix CLAUDE\.md:\d+ first for 100\.$/u,
    );
    expect(fixed?.lines.at(-1)).toBe('Found 0 errors, 0 warnings, 2 notes. Memory files score 100 of 100.');
  });

  it('types and sleeps for at most 18 s, so the GIF, with its three runs, stays within the 20 s cap', () => {
    expect(typedAndSlept('doctor')).toBeLessThanOrEqual(MAX_TYPED_AND_SLEPT);
  });
});
