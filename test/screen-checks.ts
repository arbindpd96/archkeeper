import { describe, expect, it } from 'vitest';
import type { Theme } from '../src/cli/look/theme.js';
import { BRAND } from '../src/core/brand.js';
import {
  asciiColourTheme,
  COLOUR_SEQUENCE,
  colourTheme,
  ESCAPE,
  plainTheme,
  shownLines,
  tagged,
  widthOf,
  wordsOf,
} from './look-helpers.js';

const COLUMNS = [40, 80, 120];

/** A name or text that a hostile project could hold: it clears the screen, sets a title and fakes a question. */
export const NASTY = `${ESCAPE}[2J${ESCAPE}]0;title\u0007\r\n? Overwrite (y/N)\u202e${'x'.repeat(300)}`;

/** Draws one screen in a theme. */
export type Draw = (theme: Theme) => string;

/** Holds each screen to its stored picture, to its width, and to the same words without colour. */
export function checkScreens(screens: Readonly<Record<string, Draw>>): void {
  describe.each(Object.entries(screens))('the screen %s', (name, draw) => {
    it('looks as it is stored, at three widths, without and with colour', async () => {
      const views = COLUMNS.flatMap((columns) => [
        `== ${String(columns)} columns, plain\n${draw(plainTheme(columns))}`,
        `== ${String(columns)} columns, colour\n${tagged(draw(colourTheme(columns)))}`,
      ]);
      await expect(views.join('\n').replaceAll(BRAND.displayName, '‹name›')).toMatchFileSnapshot(
        `screens/${name}.txt`,
      );
    });

    it.each([24, 40, 46, 78, 120, 400])('fits into %i columns', (columns) => {
      for (const theme of [plainTheme(columns), colourTheme(columns), asciiColourTheme(columns)]) {
        expect(widthOf(draw(theme))).toBeLessThanOrEqual(columns);
      }
    });

    it.each(COLUMNS)('says the same in plain ASCII without its colours at %i columns', (columns) => {
      const plain = draw(plainTheme(columns));
      expect(wordsOf(plain)).toBe(wordsOf(draw(asciiColourTheme(columns))));
      expect(plain).not.toMatch(/[#V:]{3}|\/\^\\/);
      expect(plain).toMatch(/^[\x20-\x7e\n]+$/);
    });
  });
}

/** Holds screens full of a hostile project's words to their width, and to no control character but the theme's colours. */
export function checkHostile(screens: Readonly<Record<string, Draw>>): void {
  describe.each(Object.entries(screens))('a hostile project on the screen %s', (_, draw) => {
    it.each(COLUMNS)('changes nothing but its own words at %i columns', (columns) => {
      for (const theme of [plainTheme(columns), colourTheme(columns)]) {
        const drawn = draw(theme);
        const lines = shownLines(drawn);

        expect(drawn.replaceAll(COLOUR_SEQUENCE, '')).not.toMatch(/[^\P{C}\n]/u);
        expect(widthOf(drawn)).toBeLessThanOrEqual(columns);
        expect(lines.filter((line) => /^\s*\? Overwrite/.test(line))).toEqual([]);
      }
    });
  });
}
