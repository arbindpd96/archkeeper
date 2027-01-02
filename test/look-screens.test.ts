import { describe, expect, it } from 'vitest';
import { BRAND, type Brand } from '../src/core/brand.js';
import { badge, rows, table } from '../src/cli/look/blocks.js';
import { BUILT, gate, HIGHEST_LIFT, mark, STONES, UNBUILT } from '../src/cli/look/banner.js';
import { columnsOf, cut, fold, toned } from '../src/cli/look/lines.js';
import type { Theme } from '../src/cli/look/theme.js';
import {
  asciiColourTheme,
  BLOCKS,
  colourTheme,
  ESCAPE,
  plainTheme,
  shownLines,
  tagged,
  widthOf,
  wordsOf,
} from './look-helpers.js';

// The gate has its small arch only from 46 to 77 columns.
const COLUMNS = [40, 60, 80, 120];

describe.each(Object.entries(BLOCKS))('the screen %s', (name, draw) => {
  it('looks as it is stored, at four widths, without and with colour', async () => {
    const views = COLUMNS.flatMap((columns) => [
      `== ${String(columns)} columns, plain\n${draw(plainTheme(columns))}`,
      `== ${String(columns)} columns, colour\n${tagged(draw(colourTheme(columns)))}`,
    ]);

    // The name stands only in src/core/brand.ts, so a stored screen has a tag for it.
    await expect(views.join('\n').replaceAll(BRAND.displayName, '‹name›')).toMatchFileSnapshot(
      `screens/${name}.txt`,
    );
  });

  it.each([24, 40, 45, 46, 77, 78, 80, 120, 400])('fits into %i columns', (columns) => {
    for (const theme of [plainTheme(columns), colourTheme(columns), asciiColourTheme(columns)]) {
      expect(widthOf(draw(theme))).toBeLessThanOrEqual(columns);
    }
  });

  it.each(COLUMNS)('says the same without its colours at %i columns', (columns) => {
    expect(wordsOf(draw(plainTheme(columns)))).toBe(wordsOf(draw(asciiColourTheme(columns))));
  });

  it.each(COLUMNS)('is printable ASCII and nothing else when plain at %i columns', (columns) => {
    expect(draw(plainTheme(columns))).toMatch(/^[\x20-\x7e\n]+$/);
  });
});

describe('gate', () => {
  const words = { title: 'setup', inside: (): string[] => [] };
  const stones = (theme: Theme, laid: number, lift = HIGHEST_LIFT): string =>
    gate(theme, words, { laid, lift }).join('\n');
  const count = (text: string, sign: string): number => text.split(sign).length - 1;

  it('lays more with each stone, and has no sketch left when the last one lies', () => {
    const sketched = Array.from({ length: STONES + 1 }, (_, laid) =>
      count(stones(asciiColourTheme(80), laid), ':'),
    );

    expect(sketched).toEqual([...new Set(sketched)].sort((a, b) => b - a));
    expect(sketched.at(-1)).toBe(0);
  });

  it('keeps its height while it is built, so that one picture can be drawn over the other', () => {
    for (const theme of [colourTheme(80), colourTheme(60)]) {
      const heights = [UNBUILT, { laid: 4, lift: HIGHEST_LIFT }, { laid: STONES, lift: 1 }, BUILT].map(
        (building) => gate(theme, words, building).length,
      );

      expect(new Set(heights).size).toBe(1);
    }
  });

  it.each([1, 2, 3, 5, 6, 9])('makes the piers high enough for %i lines', (lines) => {
    const facts = Array.from({ length: lines }, (_, i) => `fact ${String(i)}`);
    const painted = gate(asciiColourTheme(80), { title: 'setup', inside: () => facts }, BUILT);
    const drawn = shownLines(painted.join('\n'));

    for (const fact of facts) expect(drawn.find((line) => line.includes(fact))).toMatch(/^#####.*#####$/);
    expect(drawn.at(-1)).toBe('#'.repeat(72));
  });

  it('takes its name from the brand', () => {
    const brand: Brand = { ...BRAND, displayName: 'stonework' };

    expect(gate(colourTheme(80), words, BUILT, brand).join('\n')).toContain('s t o n e w o r k');
    expect(shownLines(mark(asciiColourTheme(80), 'check', '', brand).join('\n'))).toEqual([
      '/^\\  stonework check',
    ]);
  });

  it.each([24, 60, 80, 120])('is words only without colour at %i columns, for a screen reader', (columns) => {
    const facts = { title: 'Notes for Claude.', inside: () => ['Git  clean'] };
    for (const building of [UNBUILT, BUILT]) {
      expect(gate(plainTheme(columns), facts, building)).toEqual([
        BRAND.displayName,
        'Notes for Claude.',
        '',
        'Git  clean',
      ]);
    }
    expect(mark(plainTheme(columns), 'check')).toEqual([`${BRAND.displayName} check`]);
  });
});

describe('fold', () => {
  const narrow: Theme = { ...plainTheme(80), width: 20 };

  it.each(['git add -A', 'git add -A && git commit -m "Add it"'])('keeps %s in one piece', (command) => {
    expect(fold(narrow, ['Then please type ', toned('command', command), '.'])).toEqual([
      'Then please type',
      `${command}.`,
    ]);
  });

  it('breaks a word that no line can hold', () => {
    expect(fold(narrow, `see ${'x'.repeat(45)} there`)).toEqual([
      'see',
      'x'.repeat(20),
      'x'.repeat(20),
      'xxxxx there',
    ]);
  });

  it('keeps two spaces in a name', () => {
    expect(fold(narrow, 'Claude Code  Setup')).toEqual(['Claude Code  Setup']);
  });
});

describe('columnsOf', () => {
  it.each([
    ['abc', 3],
    ['店舗', 4],
    ['한국', 4],
    ['é', 1],
    ['e\u0301', 1],
    ['🚀', 2],
    [`${ESCAPE}[1;36mabc${ESCAPE}[0m`, 3],
  ])('counts %j as %i', (text, columns) => {
    expect(columnsOf(text)).toBe(columns);
  });

  it('keeps the piers straight beside a name with wide characters', () => {
    const drawn = gate(
      colourTheme(80),
      { title: '店舗', inside: (room) => rows(room, [{ label: 'Found', text: '店舗 🚀' }]) },
      BUILT,
    );

    expect(columnsOf(drawn.find((line) => line.includes('Found')) ?? '')).toBe(72);
  });
});

describe('cut', () => {
  it('ends a text that is too long with a sign, inside the width', () => {
    expect(cut(plainTheme(80), 'a long name', 8)).toBe('a lon...');
    expect(cut(colourTheme(80), 'a long name', 8)).toBe('a long …');
    expect(cut(colourTheme(80), '店舗店舗店舗', 8)).toBe('店舗店…');
  });
});

describe('table', () => {
  it('leaves room for the last column beside a very long name', () => {
    const [, line = ''] = table(plainTheme(40), ['Part', 'What'], [['n'.repeat(300), 'keeps']]);

    expect(line).toMatch(/^n+\.\.\. {2}keeps$/);
  });

  it('wraps a sentence under its own beginning', () => {
    const sentence = 'a map of your project, and a word for it';

    expect(table(plainTheme(40), ['Part', 'What'], [['map', sentence]]).slice(1)).toEqual([
      'map   a map of your project, and a',
      '      word for it',
    ]);
  });
});

describe('badge', () => {
  it.each(['done', 'look', 'danger', 'note'] as const)('has a sign and a word for %s', (kind) => {
    for (const theme of [plainTheme(80), colourTheme(80)]) {
      expect(badge(theme, kind, 'Word').text).toMatch(/^\S+ Word$/);
    }
  });
});
