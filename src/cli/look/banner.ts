import { BRAND, type Brand } from '../../core/brand.js';
import { beside, columnsOf, cut, fold, toned } from './lines.js';
import { behind, ink, inRole, painted, type Palette, type Theme, within } from './theme.js';

/** How much of the arch stands. */
export interface Building {
  /** How many of the nine stones are laid: the sill first, then left and right in turn from the ground up. */
  readonly laid: number;
  /** How high the keystone hangs above its place, in half rows. */
  readonly lift: number;
}

/** What stands in the gate. */
export interface GateWords {
  readonly title: string;
  /**
   * Short facts for the opening; a line that somebody copies or types belongs below the gate. They are printed as they
   * are, so make them with the blocks, which escape, and never of a bare text.
   */
  readonly inside: (room: Theme) => readonly string[];
}

/** A pixel of the arch; two of them, one above the other, fill a character. */
interface Pixel {
  readonly colour: keyof Palette & ('stone' | 'keystone' | 'sketch');
  /** How far down its surface it is, from 0 to 1. */
  readonly share: number;
}

/** Half a stone ring: each stone from and to a distance from the middle, and from and to a height. */
interface Arch {
  readonly half: number;
  readonly pierWidth: number;
  readonly stones: readonly (readonly [from: number, to: number, top: number, bottom: number])[];
}

const WIDE_ARCH: Arch = {
  half: 36,
  pierWidth: 5,
  stones: [
    [5, 12, 2, 7],
    [13, 20, 4, 9],
    [21, 28, 7, 12],
    [29, 36, 10, 14],
  ],
};
const NARROW_ARCH: Arch = {
  half: 20,
  pierWidth: 4,
  stones: [
    [5, 8, 2, 7],
    [9, 12, 3, 9],
    [13, 16, 5, 11],
    [17, 20, 8, 14],
  ],
};

/** Half the width of the keystone in each row of pixels. */
const KEYSTONE = [5, 5, 4, 4, 4, 4, 3, 3];
const RING = 14;
/** One stone of a pier with the gap above it: three rows of text. */
const COURSE = 6;

/** The highest the keystone hangs, which is the room kept free for it above the arch. */
export const HIGHEST_LIFT = 4;
/** How many stones the arch has besides its keystone. */
export const STONES = 9;

/** The gate before anything is written. */
export const UNBUILT: Building = { laid: 0, lift: HIGHEST_LIFT };
/** The gate once everything is in place. */
export const BUILT: Building = { laid: STONES, lift: 0 };

const NAME_ROW = 7;
const TITLE_ROW = 8;
const INSIDE_ROW = 10;
const INSIDE_COLUMN = 8;
const INSIDE_WIDTH = 57;
const TITLE_WIDTH = 54;

/**
 * The arch with the name in its opening, which begins the first screens. In a narrow window the other words stand below
 * it, and in one too narrow for the arch the small mark takes its place. Without colour there is no picture at all.
 */
export function gate(theme: Theme, words: GateWords, building: Building, brand: Brand = BRAND): string[] {
  const name = Array.from(brand.displayName).join(' ');
  const room = isTextOnly(theme) ? 0 : theme.width;
  if (room >= 2 * WIDE_ARCH.half) return wideGate(theme, words, building, name);
  const arch = { ...NARROW_ARCH, pier: 2 };
  const top =
    room >= 2 * arch.half
      ? archRows(theme, arch, building, new Map([[NAME_ROW, centred(theme, arch, name)]]))
      : mark(theme, '', '', brand);
  const inside = words.inside(theme);
  return [...top, ...fold(theme, toned('quiet', words.title)), ...(inside.length > 0 ? ['', ...inside] : [])];
}

// A screen reader reads a picture of signs out sign by sign, and NO_COLOR is how its user asks for none.
function isTextOnly({ depth }: Theme): boolean {
  return depth === 1;
}

function wideGate(theme: Theme, { title, inside }: GateWords, building: Building, name: string): string[] {
  const lines = inside(within(theme, INSIDE_WIDTH));
  const courses = Math.max(1, Math.ceil((lines.length + 1) / 3));
  const shortTitle = cut(theme, title, TITLE_WIDTH);
  const titleAt = WIDE_ARCH.half - Math.ceil(columnsOf(shortTitle) / 2);
  const words = new Map<number, Placed>([
    [NAME_ROW, centred(theme, WIDE_ARCH, name)],
    [TITLE_ROW, { column: titleAt, text: inRole(theme, 'quiet', shortTitle) }],
    ...lines.map((text, i): [number, Placed] => [INSIDE_ROW + i, { column: INSIDE_COLUMN, text }]),
  ]);
  return archRows(theme, { ...WIDE_ARCH, pier: courses * COURSE }, building, words);
}

/** A small arch, the command and what it is about, such as the project, which begin every other screen. */
export function mark(theme: Theme, command: string, about = '', brand: Brand = BRAND): string[] {
  const signs = theme.unicode ? ['█', '▀', '█'] : ['/', '^', '\\'];
  const colours = ['stone', 'keystone', 'stone'] as const;
  const arch = signs.map((sign, i) => painted(theme, ink(theme, colours[i] ?? 'stone'), sign)).join('');
  const column = isTextOnly(theme) ? 0 : 5;
  const room = within(theme, theme.width - column);
  const words = [
    toned('strong', brand.displayName),
    ...(command === '' ? [] : [' ', toned('accent', command)]),
  ];
  const line = fold(room, [...words, ...(about === '' ? [] : ['  ', toned('quiet', about)])]);
  // What it is about stays together, such as two versions, on a line of its own where the window is narrow.
  const lines =
    line.length === 1 || about === '' ? line : [...fold(room, words), ...fold(room, toned('quiet', about))];
  return isTextOnly(theme) ? lines : beside(arch, column, lines);
}

/** A painted text and the column of the gate where it begins. */
interface Placed {
  readonly column: number;
  readonly text: string;
}

type Standing = Arch & { readonly pier: number };

function centred(theme: Theme, { half }: Arch, text: string): Placed {
  return { column: half - Math.ceil(columnsOf(text) / 2), text: inRole(theme, 'strong', text) };
}

function archRows(
  theme: Theme,
  arch: Standing,
  building: Building,
  words: ReadonlyMap<number, Placed>,
): string[] {
  const rowCount = (HIGHEST_LIFT + RING + arch.pier + 2) / 2;
  return Array.from({ length: rowCount }, (_, row) => {
    const y = 2 * row - HIGHEST_LIFT;
    const cells = Array.from({ length: 2 * arch.half }, (_unused, column) =>
      cellOf(theme, pixelAt(arch, building, column, y), pixelAt(arch, building, column, y + 1)),
    );
    const placed = words.get(row);
    if (placed === undefined) return joined(theme, cells).trimEnd();
    const { column, text } = placed;
    const left = joined(theme, cells.slice(0, column));
    return left + text + joined(theme, cells.slice(column + columnsOf(text))).trimEnd();
  });
}

function pixelAt(arch: Standing, { laid, lift }: Building, column: number, y: number): Pixel | undefined {
  const right = column >= arch.half;
  const distance = right ? column - arch.half : arch.half - 1 - column;
  if (distance < (KEYSTONE[y + lift] ?? 0)) {
    return { colour: 'keystone', share: (y + lift) / KEYSTONE.length };
  }

  const turn = turnOfStone(arch, distance, y, right);
  if (turn === undefined) return undefined;
  return { colour: turn < laid ? 'stone' : 'sketch', share: Math.max(0, y) / (RING + arch.pier + 2) };
}

const ALREADY_THERE = -1;

/** When the stone at a place is laid, counted from 0; the piers are the project itself and stand from the start. */
function turnOfStone(arch: Standing, distance: number, y: number, right: boolean): number | undefined {
  if (y >= RING) return turnBelowRing(arch, distance, y - RING);
  const fromKeystone = arch.stones.findIndex(
    ([from, to, top, bottom]) => distance >= from && distance < to && y >= top && y < bottom,
  );
  if (fromKeystone === -1) return undefined;
  const fromGround = arch.stones.length - 1 - fromKeystone;
  return 1 + 2 * fromGround + (right ? 1 : 0);
}

function turnBelowRing(
  { half, pier, pierWidth }: Standing,
  distance: number,
  down: number,
): number | undefined {
  if (down === pier + 1) return 0;
  const inPier = down < pier && down % COURSE !== 0 && distance >= half - pierWidth;
  return inPier ? ALREADY_THERE : undefined;
}

/** One character of the arch and the codes that paint it. */
interface Cell {
  readonly sign: string;
  readonly codes: string;
}

const ASCII_STONES = { stone: '#', keystone: 'V', sketch: ':' };

function cellOf(theme: Theme, upper: Pixel | undefined, lower: Pixel | undefined): Cell {
  const seen = upper ?? lower;
  if (seen === undefined) return { sign: ' ', codes: '' };
  const codes = ink(theme, seen.colour, seen.share);
  if (!theme.unicode) return { sign: ASCII_STONES[seen.colour], codes };
  if (upper === undefined) return { sign: '▄', codes };
  if (lower === undefined) return { sign: '▀', codes };
  const below = ink(theme, lower.colour, lower.share);
  return below === codes ? { sign: '█', codes } : { sign: '▀', codes: `${codes};${behind(below)}` };
}

function joined(theme: Theme, cells: readonly Cell[]): string {
  const runs: Cell[] = [];
  for (const { sign, codes } of cells) {
    const last = runs.at(-1);
    if (last?.codes === codes) runs[runs.length - 1] = { sign: last.sign + sign, codes };
    else runs.push({ sign, codes });
  }
  return runs.map(({ sign, codes }) => painted(theme, codes, sign)).join('');
}
