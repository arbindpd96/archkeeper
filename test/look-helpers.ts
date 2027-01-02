import { stripVTControlCharacters } from 'node:util';
import { BRAND } from '../src/core/brand.js';
import type { Terminal } from '../src/cli/look/terminal.js';
import { MARGIN, type Theme, themeFor } from '../src/cli/look/theme.js';
import { badge, finding, meter, nextSteps, rows, table } from '../src/cli/look/blocks.js';
import { BUILT, gate, HIGHEST_LIFT, mark, UNBUILT } from '../src/cli/look/banner.js';
import { columnsOf, fold, page, toned } from '../src/cli/look/lines.js';

const WINDOW: Terminal = {
  isScreen: true,
  depth: 24,
  columns: 80,
  rows: 40,
  env: { TERM: 'xterm-256color' },
  platform: 'darwin',
};

/** A terminal window, with what a test wants different. */
export function terminal(changed: Partial<Terminal> = {}): Terminal {
  return { ...WINDOW, ...changed };
}

/** A theme with the terminal's own colours, which a stored screen can name. */
export function colourTheme(columns: number, env: NodeJS.ProcessEnv = WINDOW.env): Theme {
  return themeFor(terminal({ columns, depth: 4, env }));
}

/** A theme with colours and only ASCII signs, as on the Linux console. */
export function asciiColourTheme(columns: number): Theme {
  return colourTheme(columns, { TERM: 'linux' });
}

/** A theme without any colour. */
export function plainTheme(columns: number): Theme {
  return themeFor(terminal({ columns, isScreen: false }));
}

/** What begins every escape sequence. */
export const ESCAPE = '\u001b';

/** The only kind of sequence a block may print. */
export const COLOUR_SEQUENCE = new RegExp(`${ESCAPE}\\[([\\d;]+)m`, 'g');

const CODES: Readonly<Record<string, string>> = {
  1: 'bold',
  31: 'red',
  32: 'green',
  33: 'amber',
  36: 'teal',
  46: 'on teal',
  90: 'grey',
  100: 'on grey',
};

/** Writes each colour as a tag, such as `‹bold teal›`, and the end of it as `‹/›`. */
export function tagged(text: string): string {
  return text.replaceAll(COLOUR_SEQUENCE, (_, codes: string) => {
    if (codes === '0') return '‹/›';
    return `‹${codes
      .split(';')
      .map((code) => CODES[code] ?? `unknown ${code}`)
      .join(' ')}›`;
  });
}

/** What a screen shows without its colours, line by line. */
export function shownLines(text: string): string[] {
  return stripVTControlCharacters(text).replace(/\n$/, '').split('\n');
}

/**
 * The words of a screen in ASCII, in their order. The arch, the mark and the bar of a score are left out, as a plain
 * screen leaves them out. Line breaks do not count, since the arch has less room than the page.
 */
export function wordsOf(text: string): string {
  return shownLines(text)
    .map((line) => line.replace(/( of 100 points) {2}[#.]+/, '$1').replace(/^ *\/\^\\(?= )/, ''))
    .join(' ')
    .replace(/(?<!\S)[#V:]+(?!\S)/g, '')
    .replaceAll(Array.from(BRAND.displayName).join(' '), BRAND.displayName)
    .replace(/\s+/g, ' ')
    .trim();
}

/** A line that ends in a single name from a path, such as a backup's, which stays in one piece up to 40 columns. */
const ONLY_NAME = /^(?:.* {2,})?(?=\S*[./]|\d{8}T)[\w@./":;,-]{1,43}$/;

/** A line with a command or an address. */
const COMMAND = / (?:git|npx|claude plugin|uv|specify|\/plugin|https:\S+)(?: |$)/;

/**
 * How many columns a screen fills. A command, an address and a name in a path do not count.
 * Each of them stays in one piece, and the terminal wraps it.
 */
export function widthOf(text: string): number {
  const lines = shownLines(text).filter((line) => !COMMAND.test(line) && !ONLY_NAME.test(line));
  return Math.max(0, ...lines.map(columnsOf));
}

const inside = (theme: Theme): string[] =>
  rows(theme, [
    { label: 'Found', text: 'TypeScript, npm' },
    { label: 'Tools', text: 'prettier, eslint, vitest' },
    { label: 'Git', text: 'clean' },
  ]);

/** Every block with everyday words, by the name of its stored screens. */
export const BLOCKS: Readonly<Record<string, (theme: Theme) => string>> = {
  'gate-start': (theme) =>
    page(gate(theme, { title: 'Notes, rules and safety for Claude Code.', inside }, UNBUILT)),
  'gate-writing': (theme) =>
    page(
      gate(
        theme,
        {
          title: 'setup',
          inside: (room) => rows(room, [{ label: 'Writing', role: 'strong', text: '16 of 29 files' }]),
        },
        { laid: 5, lift: HIGHEST_LIFT },
      ),
    ),
  'gate-ready': (theme) =>
    page(
      gate(
        theme,
        {
          title: 'setup',
          inside: (room) => fold(room, [badge(room, 'done', 'Ready.'), ' 29 files are in place.']),
        },
        BUILT,
      ),
      nextSteps(theme, [
        { label: 'Commit', command: 'git add -A && git commit -m "Add the kit"' },
        { label: 'Start', command: 'claude' },
        { label: 'Type', command: '/start' },
      ]),
    ),
  check: (theme) =>
    page(
      mark(theme, 'check', 'webshop'),
      meter(theme, 76),
      finding(theme, {
        kind: 'danger',
        word: 'wrong',
        place: 'CLAUDE.md:16',
        what: 'docs/style-guide.md does not exist.',
        meaning: 'Claude Code skips it and says nothing.',
        remedy: 'Correct the path, or delete the line.',
      }),
      finding(theme, {
        kind: 'look',
        word: 'look',
        place: 'AGENTS.md:42',
        what: 'package.json has no script "e2e".',
        remedy: 'Name the script you have.',
      }),
      finding(theme, {
        kind: 'note',
        word: 'note',
        place: 'CLAUDE.md:30',
        what: '"until December 2026" has passed.',
        meaning: 'Old facts lead to wrong answers.',
      }),
      fold(theme, [
        toned('strong', 'Next'),
        '  Type ',
        toned('command', '/fix'),
        ' in Claude Code. It drafts, you decide.',
      ]),
    ),
  plan: (theme) =>
    page(
      rows(theme, [
        { label: 'new', role: 'done', text: 'AGENTS.md and 3 more files' },
        { label: 'add to', role: 'look', text: 'CLAUDE.md, .gitignore' },
        { label: 'undo', text: toned('command', `npx ${BRAND.npmName} remove`) },
        {
          label: 'Not read',
          text: 'The code, its packages and install scripts. A short list here is no proof that a project is harmless.',
        },
      ]),
    ),
  parts: (theme) =>
    page(
      table(
        theme,
        ['', 'Part', 'What it does'],
        [
          [
            toned('done', theme.signs.done),
            'safety',
            'Asks before a command that deletes or overwrites your work',
          ],
          [toned('quiet', theme.signs.note), 'design-system', 'Keeps colours and spacing in one file'],
        ],
      ),
    ),
};

/** The columns of the page a theme was made for, as it says itself. */
export function pageColumns(theme: Theme): number {
  return theme.width + 2 * MARGIN;
}
