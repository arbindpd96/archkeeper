import { describe, expect, it } from 'vitest';
import { shortHelp } from '../src/cli/help.js';
import { columnsOf } from '../src/cli/look/lines.js';
import type { Theme } from '../src/cli/look/theme.js';
import { startPage } from '../src/cli/start.js';
import type { KnownProject, StartFacts } from '../src/cli/start-facts.js';
import { BRAND } from '../src/core/brand.js';
import {
  asciiColourTheme,
  COLOUR_SEQUENCE,
  colourTheme,
  ESCAPE,
  plainTheme,
  shownLines,
  tagged,
} from './look-helpers.js';

const RUNNING = '0.4.0';
const KNOWN: KnownProject = {
  kind: 'known',
  folder: 'webshop',
  size: 'medium',
  written: { version: RUNNING, on: Array(11).fill('on'), off: Array(10).fill('off'), waiting: 0 },
};
const OLDER: KnownProject = {
  ...KNOWN,
  written: { version: '0.3.2', on: Array(11).fill('on'), off: Array(10).fill('off'), waiting: 1 },
};

const start =
  (facts: StartFacts) =>
  (theme: Theme): string =>
    startPage(theme, facts, RUNNING, BRAND);

const SCREENS: Readonly<Record<string, (theme: Theme) => string>> = {
  'start-new': start({
    kind: 'new',
    stack: ['TypeScript', 'npm'],
    tools: ['prettier', 'eslint', 'vitest'],
    git: 'clean',
  }),
  'start-empty': start({ kind: 'new', stack: [], tools: [], git: 'not-a-repo' }),
  'start-known': start(KNOWN),
  'start-older': start(OLDER),
  'start-newer': start({ kind: 'newer', folder: 'webshop', version: '0.5.0' }),
  'start-home': start({ kind: 'shared', problem: 'is your home folder, above every project of yours' }),
  help: (theme) => shortHelp(theme, BRAND),
};

const COLUMNS = [40, 80, 120];

describe.each(Object.entries(SCREENS))('the screen %s', (name, draw) => {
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
      expect(Math.max(...shownLines(draw(theme)).map(columnsOf))).toBeLessThanOrEqual(columns);
    }
  });

  it.each(COLUMNS)('says the same without its colours at %i columns', (columns) => {
    expect(shownLines(draw(asciiColourTheme(columns)))).toEqual(shownLines(draw(plainTheme(columns))));
  });

  it.each(COLUMNS)('is printable ASCII and nothing else when plain at %i columns', (columns) => {
    expect(draw(plainTheme(columns))).toMatch(/^[\x20-\x7e\n]+$/);
  });
});

describe('a hostile project', () => {
  const NASTY = `${ESCAPE}[2J${ESCAPE}]0;title\u0007\r\n? Overwrite (y/N)\u202e${'x'.repeat(300)}`;
  const hostile = {
    ...OLDER,
    folder: NASTY,
    size: NASTY,
    written: { version: `0.1.0-${'x'.repeat(300)}`, on: [], off: [], waiting: 2 },
  };

  it.each([40, 80, 120])('changes nothing on the start screen but its own words at %i columns', (columns) => {
    for (const facts of [
      hostile,
      { kind: 'newer', folder: NASTY, version: hostile.written.version } as const,
    ]) {
      const calm = facts.kind === 'newer' ? { ...facts, folder: 'a', version: '0.5.0' } : OLDER;
      for (const theme of [plainTheme(columns), colourTheme(columns)]) {
        const drawn = start(facts)(theme);
        const lines = shownLines(drawn);

        expect(drawn.replaceAll(COLOUR_SEQUENCE, '')).toMatch(/^[^\p{Cc}\p{Cf}]+$/mu);
        expect(drawn.replaceAll(COLOUR_SEQUENCE, '')).not.toMatch(/[^\P{C}\n]/u);
        expect(Math.max(...lines.map(columnsOf))).toBeLessThanOrEqual(columns);
        expect(lines.filter((line) => /^\s*\? Overwrite/.test(line))).toEqual([]);
        expect(lines.length).toBeLessThanOrEqual(shownLines(start(calm)(theme)).length + 6);
      }
    }
  });
});
