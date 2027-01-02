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
  /** Where it is, such as `CLAUDE.md:16`; empty for what is in no file. */
  readonly place: string;
  readonly what: string;
  /** Why it matters, for a screen that says more than the place, the fact and the remedy. */
  readonly meaning?: string;
  readonly remedy?: Content;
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
const SHORTEST_METER = 3;

/** A sign and a word, so that nobody needs the colour to tell a result. */
export function badge(theme: Theme, kind: Kind, word: string): Toned {
  return toned(kind === 'note' ? 'quiet' : kind, `${theme.signs[kind]} ${word}`);
}

/**
 * Labels in one column and what they say beside them.
 * The column fits the longest label, up to a third of the width; lists below each other share one through `labels`.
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

/** A table: a name that is too long is cut, and the last column, which holds sentences, wraps in the room that is left. */
export function table(
  theme: Theme,
  header: readonly string[],
  lines: readonly (readonly (string | Toned)[])[],
): string[] {
  const all = [header.map((title) => toned('quiet', title)), ...lines];
  const names = header.length - 1;
  const widths = nameWidths(theme, all, names);
  const column = widths.reduce((sum, width) => sum + width + GAP, 0);
  return all.flatMap((cells) => {
    const start = widths.map((width, i) => padded(tableCell(theme, cells[i] ?? '', width), width + GAP));
    const sentence = fold(within(theme, theme.width - column), cells[names] ?? '');
    return beside(start.join(''), column, sentence).map((line) => line.trimEnd());
  });
}

// Each column is as wide as its longest cell, as long as every column after it keeps a little room.
function nameWidths(theme: Theme, lines: readonly (readonly (string | Toned)[])[], count: number): number[] {
  const widths: number[] = [];
  let room = theme.width;
  for (let i = 0; i < count; i += 1) {
    const longest = Math.max(...lines.map((cells) => columnsOf(cut(theme, textOf(cells[i])))));
    const width = Math.min(longest, room - (count - i) * (GAP + NARROWEST_COLUMN));
    widths.push(width);
    room -= width + GAP;
  }
  return widths;
}

function textOf(cell: string | Toned = ''): string {
  return typeof cell === 'string' ? cell : cell.text;
}

function tableCell(theme: Theme, cell: string | Toned, width: number): string {
  const text = cut(theme, textOf(cell), width);
  return typeof cell === 'string' ? text : inRole(theme, cell.role, text);
}

/** A score out of 100 as a number and, where there is colour and room, a bar. */
export function meter(theme: Theme, score: number): string[] {
  const points = ' of 100 points';
  const room = theme.width - columnsOf(`${String(score)}${points}  `);
  return fold(theme, [toned('strong', String(score)), points, ...bar(theme, score, room)]);
}

// The bar only repeats the number, and without colour it is a row of signs that a screen reader reads out.
function bar(theme: Theme, score: number, room: number): (string | Toned)[] {
  const columns = Math.min(METER_COLUMNS, room);
  if (theme.depth === 1 || columns < SHORTEST_METER) return [];
  const full = Math.round((columns * Math.min(100, Math.max(0, score))) / 100);
  return [
    '  ',
    toned('accent', theme.signs.full.repeat(full)),
    toned('quiet', theme.signs.rest.repeat(columns - full)),
  ];
}

/** One finding: how bad and where, what is there, what it means, and what to do about it. */
export function finding(theme: Theme, { kind, word, place, what, meaning, remedy }: Finding): string[] {
  const room = within(theme, theme.width - FINDING_COLUMN);
  const { role, text } = badge(theme, kind, word);
  return beside(inRole(theme, role, text), FINDING_COLUMN, [
    ...(place === '' ? [] : fold(room, toned('strong', place))),
    ...fold(room, what),
    ...(meaning === undefined ? [] : fold(room, toned('quiet', meaning))),
    ...(remedy === undefined ? [] : arrowed(room, remedy)),
  ]);
}

function arrowed(theme: Theme, text: Content): string[] {
  const column = columnsOf(theme.signs.next) + 1;
  return beside(
    inRole(theme, 'accent', theme.signs.next),
    column,
    fold(within(theme, theme.width - column), text),
  );
}

/** A sentence and, on a line of its own below it, the command it speaks of. */
export function withCommand(theme: Theme, said: Content, command: string): string[] {
  return [...fold(theme, said), ...fold(theme, toned('command', command))];
}

/** One point of a list, each of its texts from a line of its own. */
export function point(theme: Theme, ...texts: readonly Content[]): string[] {
  const column = 2;
  const room = within(theme, theme.width - column);
  return beside(
    theme.signs.note,
    column,
    texts.flatMap((text) => fold(room, text)),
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
