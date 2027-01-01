import { beside, columnsOf, type Content, cut, fold, indented, padded, type Toned, toned } from './lines.js';
import { inRole, type Role, type Theme, within } from './theme.js';

/** How a result went, which gives it its sign and its colour. */
export type Kind = 'done' | 'look' | 'danger' | 'note';

/** One row of a list: a short label, and what it says. */
export interface Row {
  readonly label: string;
  /** `quiet` when left out. */
  readonly role?: Role;
  readonly text: Content;
}

/** One thing that check or scan found. */
export interface Finding {
  readonly kind: Kind;
  /** The kind in a word, such as `wrong` or `sends`. */
  readonly word: string;
  /** Where it is, such as `CLAUDE.md:16`. */
  readonly place: string;
  readonly what: string;
  readonly meaning: string;
  readonly remedy?: string;
}

/** One step for the person to take: what it is called, and what to type. */
export interface Step {
  readonly label: string;
  readonly command: string;
}

const GAP = 2;
const NARROWEST_COLUMN = 6;
const FINDING_COLUMN = 10;
const METER_COLUMNS = 25;
const ROOMY = 60;

/** A sign and a word, so that nobody needs the colour to tell a result. */
export function badge(theme: Theme, kind: Kind, word: string): Toned {
  return toned(kind === 'note' ? 'quiet' : kind, `${theme.signs[kind]} ${word}`);
}

/**
 * Labels in one column and what they say beside them. The column is as wide as the longest label, up to a third of the
 * width, or has `labels` columns, so that lists below each other can share it.
 */
export function rows(theme: Theme, items: readonly Row[], labels = labelColumns(theme, items)): string[] {
  const column = labels + GAP;
  return items.flatMap(({ label, role = 'quiet', text }) =>
    beside(
      inRole(theme, role, cut(theme, label, labels)),
      column,
      fold(within(theme, theme.width - column), text),
    ),
  );
}

function labelColumns(theme: Theme, items: readonly Row[]): number {
  const widest = Math.max(0, ...items.map(({ label }) => columnsOf(cut(theme, label))));
  return Math.min(widest, Math.floor(theme.width / 3));
}

/** A table with one line for each row: the last column gets the room that is left, and what is too long is cut. */
export function table(
  theme: Theme,
  header: readonly string[],
  lines: readonly (readonly (string | Toned)[])[],
): string[] {
  const all = [header.map((title) => toned('quiet', title)), ...lines];
  const widths = columnWidths(theme, all, header.length);
  return all.map((cells) =>
    cells
      .map((cell, i) => padded(tableCell(theme, cell, widths[i] ?? 0), widths[i] ?? 0))
      .join(' '.repeat(GAP))
      .trimEnd(),
  );
}

// Each column is as wide as its longest cell, as long as every column after it keeps a little room.
function columnWidths(
  theme: Theme,
  lines: readonly (readonly (string | Toned)[])[],
  count: number,
): number[] {
  const widths: number[] = [];
  let room = theme.width;
  for (let i = 0; i < count - 1; i += 1) {
    const longest = Math.max(...lines.map((cells) => columnsOf(cut(theme, textOf(cells[i])))));
    const width = Math.min(longest, room - (count - 1 - i) * (GAP + NARROWEST_COLUMN));
    widths.push(width);
    room -= width + GAP;
  }
  return [...widths, room];
}

function textOf(cell: string | Toned = ''): string {
  return typeof cell === 'string' ? cell : cell.text;
}

function tableCell(theme: Theme, cell: string | Toned, width: number): string {
  const text = cut(theme, textOf(cell), width);
  return typeof cell === 'string' ? text : inRole(theme, cell.role, text);
}

/** A score out of 100 as a number and a bar, with a few words after it. */
export function meter(theme: Theme, score: number, words: string): string[] {
  const columns = theme.width >= ROOMY ? METER_COLUMNS : Math.floor(theme.width / 4);
  const full = Math.round((columns * Math.min(100, Math.max(0, score))) / 100);
  return fold(theme, [
    toned('strong', String(score)),
    ' of 100  ',
    toned('accent', theme.signs.full.repeat(full)),
    toned('quiet', theme.signs.rest.repeat(columns - full)),
    `  ${words}`,
  ]);
}

/** One finding: how bad and where, what is there, what it means, and what to do about it. */
export function finding(theme: Theme, { kind, word, place, what, meaning, remedy }: Finding): string[] {
  const room = within(theme, theme.width - FINDING_COLUMN);
  const { role, text } = badge(theme, kind, word);
  return beside(inRole(theme, role, text), FINDING_COLUMN, [
    ...fold(room, toned('strong', place)),
    ...fold(room, what),
    ...fold(room, toned('quiet', meaning)),
    ...(remedy === undefined ? [] : arrowed(room, remedy)),
  ]);
}

function arrowed(theme: Theme, text: string): string[] {
  const column = columnsOf(theme.signs.next) + 1;
  return beside(
    inRole(theme, 'accent', theme.signs.next),
    column,
    fold(within(theme, theme.width - column), text),
  );
}

/** Numbered steps; each command has a line of its own, so that a triple click copies nothing else. */
export function nextSteps(theme: Theme, steps: readonly Step[]): string[] {
  const column = 3;
  const room = within(theme, theme.width - column);
  return steps.flatMap(({ label, command }, i) => [
    ...(i > 0 ? [''] : []),
    ...beside(inRole(theme, 'quiet', String(i + 1)), column, fold(room, label)),
    ...indented(fold(room, toned('command', command)), column),
  ]);
}
