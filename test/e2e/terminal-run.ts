import { expect } from 'vitest';
import { BRAND } from '../../src/core/brand.js';
import { type InitSetup, runCommand } from '../init-helpers.js';
import { TerminalScreen } from './terminal-screen.js';

/** The window of both drivers, unless a plan names other columns. */
export const ROWS = 50;
export const COLUMNS = 100;

/** The text to wait for, and the keys to type then. */
export type Step = readonly [text: string, keys: string];

/** What to type, and how: `slow` reads as a slow terminal does, a few hundred bytes and then a pause. */
export interface Plan {
  readonly steps: readonly Step[];
  readonly slow: boolean;
  /** How many seconds the program may go on printing; each driver has a limit of its own. */
  readonly limit?: number;
  /** 100 unless given; only the driver for Windows takes another number. */
  readonly columns?: number;
}

/** What a driver reports: how the program ended, and every byte the terminal got. */
export interface Driven {
  readonly code: number | null;
  /** It printed nothing for too long, so the driver ended it. */
  readonly stalled: boolean;
  /** It printed for too long, so the driver ended it. */
  readonly endless: boolean;
  readonly unanswered: readonly string[];
  readonly raw: string;
}

/** The same with what stands on the screen. */
export interface Seen extends Driven {
  readonly colour: boolean;
  readonly text: string;
  readonly isCursorShown: boolean;
}

/** Lays out what a driver reports, in the same way on every system. */
export function seenIn(driven: Driven, columns = COLUMNS): Seen {
  const screen = new TerminalScreen(columns, ROWS);
  screen.write(driven.raw);
  const { isCursorShown } = screen;
  return { ...driven, colour: driven.raw.includes('\u001b[38;'), text: screen.text(), isCursorShown };
}

/** What must stand on the screen: the text of the pages, and the questions between them. */
export interface Wanted {
  readonly text: string;
  readonly questions: readonly string[];
}

/** Runs the kit's own source for a person in `dir`, with no terminal between, and lays out what it prints. */
export async function wantedScreen(
  dir: string,
  command: string | undefined,
  answers: NonNullable<InitSetup['answers']>,
  columns = COLUMNS,
): Promise<Wanted> {
  const terminal = { columns, rows: ROWS, depth: 8 };
  const window = { interactive: true, env: { TERM: 'xterm-256color' }, terminal };
  const ran = await runCommand(command, dir, [], { ...window, git: 'real', brand: BRAND, answers });
  const raw = `${ran.stdout}${ran.stderr}`.replaceAll('\n', '\r\n');
  const { text } = seenIn({ code: ran.code, stalled: false, endless: false, unanswered: [], raw }, columns);
  return { text, questions: ran.asked.map((question) => question.split(': ')[0] ?? question) };
}

/** A line of a question: its bar, its sign or its end, which the page around it does not have. */
const OF_A_QUESTION = /^[│◆└]/u;

// With more colours an edge between two shades is half a block on the other colour, in place of a full one.
function pageLines(text: string): string[] {
  const lines = text.replaceAll('▀', '█').split('\n');
  return lines.filter((line) => line !== '' && !OF_A_QUESTION.test(line));
}

/** Expects each line of the pages, the arch included, and each question whole, and the cursor back at the end. */
export function checkScreen(seen: Seen, { text, questions }: Wanted): void {
  expect(pageLines(seen.text), seen.text).toEqual(pageLines(text));
  for (const question of questions) expect(seen.text.split('\n')).toContain(`◆  ${question}`);
  expect(seen.text).not.toContain('\uFFFD');
  expect(seen.isCursorShown, 'the cursor is shown at the end').toBe(true);
}
