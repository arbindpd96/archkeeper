import { describe, expect, it } from 'vitest';
import { shortHelp } from '../src/cli/help.js';
import { columnsOf } from '../src/cli/look/lines.js';
import type { Theme } from '../src/cli/look/theme.js';
import { startPage } from '../src/cli/start.js';
import type { KnownProject, StartFacts } from '../src/cli/start-facts.js';
import { BRAND } from '../src/core/brand.js';
import { npxLine } from '../src/core/command-words.js';
import { colourTheme, plainTheme, shownLines } from './look-helpers.js';
import { checkHostile, checkScreens, NASTY } from './screen-checks.js';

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

checkScreens(SCREENS);

describe('the command that opens the start screen', () => {
  it.each(['help', 'start-home'] as const)(
    'works without an install, and is whole on a line, in %s',
    (name) => {
      for (const columns of [24, 32, 40, 80, 120]) {
        const text = SCREENS[name]?.(plainTheme(columns)) ?? '';
        expect(text).toMatch(new RegExp(`(?:^|\\s)${npxLine()}(?:\\.| in|\\n)`, 'u'));
        expect(text).not.toMatch(new RegExp(`(?:type|start)\\s+${BRAND.binName}\\b`, 'u'));
      }
    },
  );
});

const LONG_VERSION = `0.1.0-${'x'.repeat(300)}`;
const HOSTILE: KnownProject = {
  ...OLDER,
  folder: NASTY,
  size: NASTY,
  written: { version: LONG_VERSION, on: [], off: [], waiting: 2 },
};
const HOSTILE_NEWER = { kind: 'newer', folder: NASTY, version: LONG_VERSION } as const;

checkHostile({ 'start-older': start(HOSTILE), 'start-newer': start(HOSTILE_NEWER) });

describe('a hostile project on the start screen', () => {
  it.each([40, 80, 120])('adds few lines and fills no more than %i columns', (columns) => {
    for (const facts of [HOSTILE, HOSTILE_NEWER]) {
      const calm = facts.kind === 'newer' ? { ...facts, folder: 'a', version: '0.5.0' } : OLDER;
      for (const theme of [plainTheme(columns), colourTheme(columns)]) {
        const lines = shownLines(start(facts)(theme));
        expect(Math.max(...lines.map(columnsOf))).toBeLessThanOrEqual(columns);
        expect(lines.length).toBeLessThanOrEqual(shownLines(start(calm)(theme)).length + 6);
      }
    }
  });
});
