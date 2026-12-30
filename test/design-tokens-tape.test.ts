import { describe, expect, it } from 'vitest';
import { MAX_TYPED_AND_SLEPT, playTape, rowsOf, SCREEN, typedAndSlept } from './tape-player.js';

describe('design-tokens.tape', () => {
  it('shows the mistake, then the import that mends it, each screen within its frame', async () => {
    const { screens, runs, waits } = await playTape('design-tokens', []);
    expect(runs.map(({ code }) => code)).toEqual([1, 0, 0]);
    const [mistake = '', mended = ''] = screens.map((screen) => screen.map(({ text }) => text).join('\n'));
    expect(mistake).toContain('design.tokens.json:5: error: color.button refers to "{color.brnad}"');
    expect(mended).toMatch(/Added \(1\):\n {2}color\.danger\nChanged \(1\):\n {2}color\.button\nKept/u);
    expect(mended).toContain('Problems: 0.');
    for (const screen of screens) expect(rowsOf(screen)).toBeLessThanOrEqual(SCREEN.rows);
    expect(waits).toHaveLength(2);
    for (const { pattern, after } of waits) {
      const shown = after.flatMap(({ lines }) => lines).filter((line) => new RegExp(pattern, 'u').test(line));
      expect(shown, pattern).toHaveLength(1);
    }
    expect(typedAndSlept('design-tokens')).toBeLessThanOrEqual(MAX_TYPED_AND_SLEPT);
  });
});
