import { expect } from 'vitest';
import type { Choice, Prompter } from '../../src/cli/prompts.js';
import { BRAND } from '../../src/core/brand.js';
import { runCommand } from '../init-helpers.js';
import { TerminalScreen } from './terminal-screen.js';

/** The window of both drivers, unless a plan names other columns. */
export const ROWS = 50;
export const COLUMNS = 100;

const ENTER = '\r';
const UP = '\u001b[A';
const DOWN = '\u001b[B';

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
  /** A line that stood in the terminal before the program began; Windows opens its console empty. */
  readonly before?: string;
  readonly raw: string;
}

/** The same with what stands on the screen. */
export interface Seen extends Driven {
  readonly colour: boolean;
  readonly text: string;
  readonly isCursorShown: boolean;
  readonly isPlain: boolean;
}

/** Lays out what a driver reports, in the same way on every system. */
export function seenIn(driven: Driven, columns = COLUMNS): Seen {
  const screen = new TerminalScreen(columns, ROWS);
  screen.write(driven.raw);
  const { isCursorShown, isPlain } = screen;
  return {
    ...driven,
    colour: driven.raw.includes('\u001b[38;'),
    text: screen.text(),
    isCursorShown,
    isPlain,
  };
}

/** What must stand on the screen at the end, and what to type to get there. */
export interface Wanted {
  readonly text: string;
  readonly steps: readonly Step[];
}

/** What a person types to get from the answer that is marked to the one they pick. */
function keysTo(labels: readonly string[], from: number, to: number): Step[] {
  const [name = ''] = (labels[from] ?? '').split('  ');
  const text = `Enter takes: ${name}`;
  if (from === to) return [[text, ENTER]];
  const next = from + Math.sign(to - from);
  return [[text, next > from ? DOWN : UP], ...keysTo(labels, next, to)];
}

/** Picks the answers by their values, notes the keys for it, and prints each question as it stands once answered. */
function picking(picks: readonly string[], steps: Step[], print: (text: string) => void): Prompter {
  const left = [...picks];
  const select = <Value extends string>(
    message: string,
    choices: readonly Choice<Value>[],
    initial: Value,
  ): Promise<Value> => {
    const pick = left.shift();
    const picked = choices.find(({ value }) => value === pick);
    if (picked === undefined) throw new Error(`"${message}" has no answer ${String(pick)}`);
    const from = choices.findIndex(({ value }) => value === initial);
    const labels = choices.map(({ label }) => label);
    steps.push(...keysTo(labels, from, choices.indexOf(picked)));
    print(`│\n◆  ${message}\n│  ${picked.label}\n\n`);
    return Promise.resolve(picked.value);
  };
  const choices = [
    { value: 'yes', label: 'Yes' },
    { value: 'no', label: 'No' },
  ] as const;
  return {
    select,
    confirm: async (message, initial) => (await select(message, choices, initial ? 'yes' : 'no')) === 'yes',
    text: () => Promise.reject(new Error('No run here types a text.')),
  };
}

/** A terminal as a test needs it: its width, and how many bits its colours have. */
export interface Window {
  readonly columns?: number;
  readonly depth: number;
}

/**
 * Runs the kit's own source for a person in `dir`, with no terminal between, and lays out what it prints.
 * `picks` are the values of the answers. So no text of a page or a question is written down in a test.
 */
export async function wantedScreen(
  dir: string,
  command: string | undefined,
  picks: readonly string[],
  { columns = COLUMNS, depth }: Window,
): Promise<Wanted> {
  const steps: Step[] = [];
  let raw = '';
  const print = (text: string): void => {
    raw += text.replaceAll('\n', '\r\n');
  };
  const { code } = await runCommand(command, dir, [], {
    interactive: true,
    env: { TERM: 'xterm-256color' },
    terminal: { columns, rows: ROWS, depth },
    git: 'real',
    brand: BRAND,
    prompter: picking(picks, steps, print),
    onOutput: print,
    onWarning: print,
  });
  const { text } = seenIn({ code, stalled: false, endless: false, unanswered: [], raw }, columns);
  return { text, steps };
}

/** Expects every line in its place, the arch, each question with its answer and the empty ones too. */
export function checkScreen(seen: Seen, { text }: Wanted): void {
  const lines = [...(seen.before === undefined ? [] : [seen.before]), ...text.split('\n')];
  expect(seen.text.split('\n'), seen.text).toEqual(lines);
  expect(seen.isCursorShown, 'the cursor is shown at the end').toBe(true);
  expect(seen.isPlain, 'no colour is left on at the end').toBe(true);
}
