import { inCi, type Terminal } from './terminal.js';

type Background = 'dark' | 'light' | 'unknown';

/**
 * One colour, or two that a surface fades between from top to bottom. Where a terminal has only 256 colours a fade would
 * jump between a few of them, so such a surface names the one it has there.
 */
type Shade = readonly [only: string] | readonly [from: string, to: string, of256: number];

/** The colours of the look by name. */
export type Palette = Readonly<Record<keyof typeof TERMINALS_OWN, Shade>>;

/** What a text is for, which decides its colour and weight. */
export type Role = 'strong' | 'quiet' | 'accent' | 'command' | 'look' | 'danger' | 'done';

/** The signs of the look, each one or a few characters. */
export type Signs = typeof UNICODE_SIGNS;

/** How to look in one terminal; every block takes it first. */
export interface Theme {
  /** Bits of colour; 1 is plain text without any escape sequence. */
  readonly depth: number;
  readonly palette: Palette;
  readonly unicode: boolean;
  readonly signs: Signs;
  /** How many columns a block may fill, without the margin of the page. */
  readonly width: number;
  readonly moves: boolean;
}

/** The columns left free at each side of a page, where the questions have their bar. */
export const MARGIN = 3;

const WIDEST_PAGE = 100;
const USUAL_COLUMNS = 80;
const NARROWEST_PAGE = 24;

const TERMINALS_OWN = {
  teal: 36,
  amber: 33,
  red: 31,
  green: 32,
  grey: 90,
  stone: 36,
  keystone: 33,
  sketch: 90,
};

/** Text has a contrast of 3 to 1 or more on its background, and with an unknown one on black and on white. */
export const PALETTES: Readonly<Record<Background, Palette>> = {
  dark: {
    teal: ['#5fd3bf'],
    amber: ['#ffbf47'],
    red: ['#ff7b72'],
    green: ['#7ddb8a'],
    grey: ['#8aa39d'],
    stone: ['#6fdcc8', '#2a9988', 79],
    keystone: ['#ffcf6e', '#f59e0b', 214],
    sketch: ['#2f5750', '#25463f', 238],
  },
  light: {
    teal: ['#0b7264'],
    amber: ['#9a5200'],
    red: ['#b42318'],
    green: ['#1a7431'],
    grey: ['#566b66'],
    stone: ['#2aa491', '#0e6a5d', 29],
    keystone: ['#f0a021', '#c96f04', 172],
    sketch: ['#bcd9d3', '#a9cbc4', 252],
  },
  unknown: {
    teal: ['#128f7f'],
    amber: ['#b87400'],
    red: ['#e5484d'],
    green: ['#2e8f46'],
    grey: ['#7d8a87'],
    stone: ['#46c2ae', '#2a9988', 36],
    keystone: ['#ffcf6e', '#f59e0b', 214],
    sketch: ['#8c9a97', '#8c9a97', 245],
  },
};

const UNICODE_SIGNS = {
  done: '✓',
  look: '!',
  danger: '✗',
  note: '·',
  next: '→',
  more: '…',
  full: '█',
  rest: '░',
};

const ASCII_SIGNS: Signs = {
  done: '+',
  look: '!',
  danger: 'x',
  note: '-',
  next: '->',
  more: '...',
  full: '#',
  rest: '.',
};

const ROLES: Readonly<Record<Role, { readonly bold?: true; readonly colour?: keyof Palette }>> = {
  strong: { bold: true },
  quiet: { colour: 'grey' },
  accent: { colour: 'teal' },
  command: { bold: true, colour: 'teal' },
  look: { bold: true, colour: 'amber' },
  danger: { bold: true, colour: 'red' },
  done: { bold: true, colour: 'green' },
};

/**
 * Decides how to look in a terminal, and is plain whenever it is not sure that more is wanted and works there.
 * `scripted` says that the command runs with `--json` or `--yes`.
 */
export function themeFor(terminal: Terminal, scripted = false): Theme {
  const plain = scripted || isPlain(terminal);
  const unicode = !plain && drawsUnicode(terminal);
  return {
    depth: plain ? 1 : terminal.depth,
    palette: PALETTES[backgroundOf(terminal.env)],
    unicode,
    signs: unicode ? UNICODE_SIGNS : ASCII_SIGNS,
    width: pageWidth(terminal.columns),
    moves: unicode,
  };
}

function isPlain({ isScreen, depth, env }: Terminal): boolean {
  return !isScreen || depth < 4 || Boolean(env.NO_COLOR) || env.TERM === 'dumb' || inCi(env);
}

function drawsUnicode({ env, platform }: Terminal): boolean {
  if (platform !== 'win32') return env.TERM !== 'linux';
  return Boolean(env.WT_SESSION) || env.TERM_PROGRAM === 'vscode' || env.TERM?.startsWith('xterm') === true;
}

// COLORFGBG ends with the background's number among the terminal's 16 colours: 7 and the bright ones are light.
function backgroundOf({ COLORFGBG: colours }: NodeJS.ProcessEnv): Background {
  const last = colours?.split(';').at(-1) ?? '';
  if (!/^\d+$/.test(last)) return 'unknown';
  const number = Number(last);
  return number === 7 || number > 8 ? 'light' : 'dark';
}

function pageWidth(columns: number): number {
  const page = Math.min(columns === 0 ? USUAL_COLUMNS : columns, WIDEST_PAGE);
  return Math.max(NARROWEST_PAGE, page) - 2 * MARGIN;
}

/** The same theme for a block that has fewer columns. */
export function within(theme: Theme, width: number): Theme {
  return { ...theme, width: Math.min(theme.width, width) };
}

/** A text in the colour and weight of its role. */
export function inRole(theme: Theme, role: Role, text: string): string {
  const { bold, colour } = ROLES[role];
  const codes = [bold && '1', colour && ink(theme, colour)];
  return painted(theme, codes.filter(Boolean).join(';'), text);
}

/** A text with the parameters of an escape sequence, or as it is in a plain theme. */
export function painted(theme: Theme, codes: string, text: string): string {
  if (theme.depth === 1 || codes === '' || text === '') return text;
  return `\u001b[${codes}m${text}\u001b[0m`;
}

/** The parameters that set a colour of the palette; `share` is how far down a surface that fades it is. */
export function ink(theme: Theme, colour: keyof Palette, share = 0): string {
  if (theme.depth < 8) return String(TERMINALS_OWN[colour]);
  const [from, to = from, of256] = theme.palette[colour];
  const start = channels(from);
  if (theme.depth < 24) return `38;5;${String(of256 ?? nearestOf256(start))}`;
  const end = channels(to);
  const mixed = start.map((value, i) => Math.round(value + ((end[i] ?? value) - value) * share));
  return `38;2;${mixed.join(';')}`;
}

/** The same colour behind the text: in every notation its first number is 10 higher. */
export function behind(codes: string): string {
  return codes.replace(/^\d+/, (first) => String(Number(first) + 10));
}

function channels(hex: string): number[] {
  return [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
}

// Colours 16 to 231 of the 256 are a cube with these six steps of red, green and blue.
const CUBE_STEPS = [0, 95, 135, 175, 215, 255];

function nearestOf256(rgb: readonly number[]): number {
  const steps = rgb.map((value) => {
    const distances = CUBE_STEPS.map((step) => Math.abs(step - value));
    return distances.indexOf(Math.min(...distances));
  });
  return steps.reduce((sum, step) => sum * 6 + step, 0) + 16;
}
