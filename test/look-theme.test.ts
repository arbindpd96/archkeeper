import type { WriteStream } from 'node:tty';
import { describe, expect, it } from 'vitest';
import { gate, HIGHEST_LIFT } from '../src/cli/look/banner.js';
import { canAsk, type Terminal, terminalOf } from '../src/cli/look/terminal.js';
import { ink, inRole, PALETTES, type Palette, type Theme, themeFor } from '../src/cli/look/theme.js';
import { terminal } from './look-helpers.js';

const PLAIN = { depth: 1, unicode: false, moves: false };
const WINDOWS = { platform: 'win32' } as const;

describe('themeFor', () => {
  it.each<[string, Partial<Terminal>]>([
    ['a pipe', { isScreen: false }],
    ['NO_COLOR', { env: { TERM: 'xterm-256color', NO_COLOR: '1' } }],
    ['a dumb terminal', { env: { TERM: 'dumb' } }],
    ['CI', { env: { TERM: 'xterm-256color', CI: 'true' } }],
    ['a terminal without colours', { depth: 1 }],
  ])('is plain for %s', (_, changed) => {
    expect(themeFor(terminal(changed))).toMatchObject(PLAIN);
  });

  it('is plain for a command that a script runs', () => {
    expect(themeFor(terminal(), true)).toMatchObject(PLAIN);
  });

  it.each<[string, Partial<Terminal>, Partial<Theme>]>([
    ['a macOS window', {}, { depth: 24, unicode: true, moves: true }],
    ['256 colours', { depth: 8 }, { depth: 8, unicode: true, moves: true }],
    ['an empty NO_COLOR', { env: { TERM: 'xterm', NO_COLOR: '' } }, { depth: 24, unicode: true }],
    ['CI=false', { env: { TERM: 'xterm', CI: 'false' } }, { depth: 24, unicode: true }],
    ['the Linux console', { depth: 4, env: { TERM: 'linux' } }, { depth: 4, unicode: false, moves: false }],
    ['the old Windows console', { ...WINDOWS, env: {} }, { depth: 24, unicode: false, moves: false }],
    ['Windows Terminal', { ...WINDOWS, env: { WT_SESSION: 'a' } }, { unicode: true, moves: true }],
    ['VS Code on Windows', { ...WINDOWS, env: { TERM_PROGRAM: 'vscode' } }, { unicode: true }],
    ['Git Bash', { ...WINDOWS, env: { TERM: 'xterm' } }, { unicode: true }],
  ])('knows %s', (_, changed, expected) => {
    expect(themeFor(terminal(changed))).toMatchObject(expected);
  });

  it.each([
    [undefined, 'unknown'],
    ['15;0', 'dark'],
    ['0;15', 'light'],
    ['0;default;7', 'light'],
    ['12;8', 'dark'],
    ['default;default', 'unknown'],
    ['', 'unknown'],
  ] as const)('takes COLORFGBG %j for a background that is %s', (COLORFGBG, background) => {
    const env = { TERM: 'xterm', ...(COLORFGBG === undefined ? {} : { COLORFGBG }) };

    expect(themeFor(terminal({ env })).palette).toBe(PALETTES[background]);
  });

  it.each([
    [0, 74],
    [10, 18],
    [40, 34],
    [80, 74],
    [400, 94],
  ])('of %i columns gives a block %i', (columns, width) => {
    expect(themeFor(terminal({ columns })).width).toBe(width);
  });
});

describe('terminalOf', () => {
  it('reads a stream that is no terminal', () => {
    expect(terminalOf({}, {}, 'linux')).toEqual({
      isScreen: false,
      depth: 1,
      columns: 0,
      rows: 0,
      env: {},
      platform: 'linux',
    });
  });

  it('reads a window, and asks it for its colours with the same environment', () => {
    const env = { TERM: 'xterm-256color' };
    const window: Partial<WriteStream> = {
      isTTY: true,
      columns: 90,
      rows: 30,
      getColorDepth: (asked) => (asked === env ? 8 : 1),
    };

    expect(terminalOf(window, env, 'linux')).toMatchObject({
      isScreen: true,
      depth: 8,
      columns: 90,
      rows: 30,
    });
  });
});

describe('canAsk', () => {
  it.each<[string, Partial<Terminal>, boolean, boolean]>([
    ['a window with a keyboard', {}, true, true],
    ['NO_COLOR', { env: { TERM: 'xterm', NO_COLOR: '1' } }, true, true],
    ['a pipe as keyboard', {}, false, false],
    ['a pipe as output', { isScreen: false }, true, false],
    ['CI', { env: { CI: 'true' } }, true, false],
    ['a dumb terminal', { env: { TERM: 'dumb' } }, true, false],
  ])('knows %s', (_, changed, isTTY, expected) => {
    expect(canAsk(terminal(changed), { isTTY })).toBe(expected);
  });
});

type Rgb = readonly [number, number, number];

const BACKGROUNDS = {
  dark: [
    [0, 0, 0],
    [0x1e, 0x1e, 0x1e],
  ],
  light: [
    [0xff, 0xff, 0xff],
    [0xfd, 0xf6, 0xe3],
  ],
} as const;
const TEXT_COLOURS = ['teal', 'amber', 'red', 'green', 'grey'] as const satisfies readonly (keyof Palette)[];

function luminance(rgb: Rgb): number {
  const [red, green, blue] = rgb.map((value) => {
    const share = value / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(one: Rgb, other: Rgb): number {
  const [darker = 0, lighter = 0] = [luminance(one), luminance(other)].sort((a, b) => a - b);
  return (lighter + 0.05) / (darker + 0.05);
}

function shownColour(codes: string): Rgb {
  const numbers = codes.split(';').slice(2).map(Number);
  const [index = 0] = numbers;
  if (numbers.length === 3) return numbers as unknown as Rgb;
  const step = (place: number): number =>
    [0, 95, 135, 175, 215, 255][Math.floor((index - 16) / place) % 6] ?? 0;
  return [step(36), step(6), step(1)];
}

describe('the colours of text', () => {
  it.each([
    ['dark', 24, BACKGROUNDS.dark],
    ['dark', 8, BACKGROUNDS.dark],
    ['light', 24, BACKGROUNDS.light],
    ['light', 8, BACKGROUNDS.light],
    ['unknown', 24, [...BACKGROUNDS.dark, ...BACKGROUNDS.light]],
    ['unknown', 8, [...BACKGROUNDS.dark, ...BACKGROUNDS.light]],
  ] as const)('can be read on a background that is %s, with %i bits', (background, depth, behind) => {
    const theme = { ...themeFor(terminal({ depth })), palette: PALETTES[background] };
    const weak = TEXT_COLOURS.flatMap((colour) =>
      behind
        .map((rgb) => ({ colour, on: rgb, contrast: contrast(shownColour(ink(theme, colour)), rgb) }))
        .filter((pair) => pair.contrast < 3),
    );

    expect(weak).toEqual([]);
  });
});

describe('the stones of the arch', () => {
  const WHITE = [0xff, 0xff, 0xff] as const;

  it('weigh more once they are laid, also on a white window that does not say so', () => {
    const theme = { ...themeFor(terminal()), palette: PALETTES.unknown };
    const onWhite = (colour: 'stone' | 'sketch', share: number): number =>
      contrast(shownColour(ink(theme, colour, share)), WHITE);

    expect(onWhite('sketch', 0)).toBeLessThan(3);
    expect(onWhite('sketch', 1)).toBeLessThan(onWhite('stone', 1));
  });
});

describe('ink', () => {
  const at = (depth: number): Theme => ({ ...themeFor(terminal({ depth })), palette: PALETTES.dark });

  it('speaks the three notations of a terminal', () => {
    expect(ink(at(24), 'teal')).toBe('38;2;95;211;191');
    expect(ink(at(8), 'teal')).toBe('38;5;79');
    expect(ink(at(4), 'teal')).toBe('36');
  });

  it('fades a surface from its first colour to its second', () => {
    expect(ink(at(24), 'keystone', 0)).toBe('38;2;255;207;110');
    expect(ink(at(24), 'keystone', 1)).toBe('38;2;245;158;11');
  });

  it.each(['dark', 'light', 'unknown'] as const)(
    'has one colour for each surface of the arch with 256 colours, when the background is %s',
    (background) => {
      const theme = { ...at(8), palette: PALETTES[background] };
      const drawn = gate(theme, { title: '', inside: () => [] }, { laid: 5, lift: HIGHEST_LIFT }).join('\n');
      const colours = [...drawn.matchAll(/38;5;(\d+)/g)].map(([, number]) => number);

      expect(new Set(colours).size).toBe(3);
    },
  );

  it('gives a text its weight, and ends it', () => {
    expect(inRole(at(4), 'command', 'claude')).toBe('\u001b[1;36mclaude\u001b[0m');
    expect(inRole(at(1), 'command', 'claude')).toBe('claude');
  });
});
