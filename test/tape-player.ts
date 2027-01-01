import { readFileSync } from 'node:fs';
import path from 'node:path';
import { BRAND, type Brand } from '../src/core/brand.js';
import { commitFiles, fixtureCopy, git, REPO_ROOT, writeFiles } from './helpers.js';
import {
  type InitSetup,
  runDoctor,
  runInit,
  runModules,
  runTokens,
  runUninstall,
  runUpdate,
} from './init-helpers.js';

const TAPES = path.join(REPO_ROOT, 'docs/media/tapes');
/**
 * The most a screen may fill. The frame of 1100×560 in JetBrains Mono 16 holds 23 rows of 100 columns on the CI
 * renderer (docs/mistakes.md).
 */
export const SCREEN = { rows: 22, columns: 100 };
/** VHS's bash prompt, which starts each line typed. */
export const PROMPT = '> ';
/** The seconds a tape may type and sleep: the GIF's cap is 20 s, and the runs and VHS's start take some of it. */
export const MAX_TYPED_AND_SLEPT = 18;

/** One command of a typed line: what it printed, stdout then stderr, and its exit code. */
export interface Ran {
  readonly command: string;
  readonly code: number;
  readonly lines: readonly string[];
  /**
   * Whether the first line names the project folder, as all kit commands but `tokens` do.
   * That is a short /tmp path on the renderer and a longer one here.
   */
  readonly named: boolean;
  readonly clears: boolean;
}

/** One line on a screen; `named` is the line with the project folder, which takes one row on the renderer. */
export interface Row {
  readonly text: string;
  readonly named: boolean;
}

/** A `Wait+Screen` of the tape. */
export interface Wait {
  readonly pattern: string;
  /** What the line typed just before the wait printed. */
  readonly after: readonly Ran[];
}

/** A tape as it played: its screens, from one clear to the next, and what ran in what order. */
export interface Played {
  readonly dir: string;
  readonly screens: readonly (readonly Row[])[];
  readonly runs: readonly Ran[];
  readonly waits: readonly Wait[];
  readonly typed: readonly string[];
}

/** What stands in for a command of the tape's shell, with the match of its pattern. */
export type Player = (dir: string, match: RegExpExecArray, setup: InitSetup) => Ran | Promise<Ran>;

const RUNNERS: Readonly<Record<string, typeof runTokens>> = {
  init: runInit,
  update: runUpdate,
  uninstall: runUninstall,
  doctor: runDoctor,
  modules: runModules,
  tokens: runTokens,
};

function tapeText(tape: string): string {
  return readFileSync(path.join(TAPES, `${tape}.tape`), 'utf8');
}

function fixtureOf(tape: string): string {
  const name = /^# fixture: (\S+)$/mu.exec(tapeText(tape))?.[1];
  if (name === undefined) throw new Error(`${tape}.tape names no fixture`);
  return name;
}

function filled(text: string): string {
  return text.replace(/\{\{brand\.(\w+)\}\}/gu, (match, key: string) => {
    const value: unknown = BRAND[key as keyof Brand];
    if (typeof value !== 'string') throw new Error(`the tape's ${match} names no brand string`);
    return value;
  });
}

// The tape's commands in order, each as its name (a speed such as @10ms left off) and its argument.
function tapeCommands(tape: string): (readonly [name: string, argument: string])[] {
  return tapeText(tape)
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.startsWith('#'))
    .map((line) => {
      const [name = '', ...argument] = line.split(' ');
      return [name.replace(/@\S+$/u, ''), argument.join(' ')] as const;
    });
}

function linesOf(text: string): string[] {
  return text === '' ? [] : text.replace(/\n$/u, '').split('\n');
}

/** Wraps a line as `fold -s` does: after the last space that fits. */
export function folded(line: string, width: number): string[] {
  if (line.length <= width) return [line];
  const space = line.lastIndexOf(' ', width - 1);
  const at = space === -1 ? width : space + 1;
  return [line.slice(0, at), ...folded(line.slice(at), width)];
}

/** What a command did: by default it printed nothing and exited 0. */
export function ranOf(command: string, lines: readonly string[] = [], more: Partial<Ran> = {}): Ran {
  return { command, code: 0, lines, named: false, clears: false, ...more };
}

async function runKit(
  dir: string,
  [command, name = '', args]: RegExpExecArray,
  setup: InitSetup,
): Promise<Ran> {
  const run = RUNNERS[name];
  if (run === undefined) throw new Error(`the tape runs ${name}, which is not a kit command`);
  const result = await run(dir, args?.split(' ') ?? [], setup);
  const lines = [...linesOf(result.stdout), ...linesOf(result.stderr)];
  return ranOf(command, lines, { code: result.code, named: name !== 'tokens' });
}

function echoInto(dir: string, [command, text = '', file = '']: RegExpExecArray): Ran {
  writeFiles(dir, { [file]: `${text}\n` });
  return ranOf(command);
}

// What the tapes' shell runs: the kit in-process, echo into a file, and git itself.
const PLAYERS: readonly (readonly [RegExp, Player])[] = [
  [/^clear$/u, (_dir, [command]) => ranOf(command, [], { clears: true })],
  [/^git status --short$/u, (dir, [command]) => ranOf(command, linesOf(git(dir, 'status', '--short')))],
  [new RegExp(`^${BRAND.binName} (init|update|uninstall|doctor|modules|tokens)(?: (.+))?$`, 'u'), runKit],
  [/^echo '([^']*)' > (\S+)$/u, echoInto],
];

type Players = typeof PLAYERS;

async function runCommand(dir: string, command: string, setup: InitSetup, players: Players): Promise<Ran> {
  for (const [pattern, player] of players) {
    const match = pattern.exec(command);
    if (match !== null) return player(dir, match, setup);
  }
  throw new Error(`the tape runs ${command}, which this test cannot play; add a player for it`);
}

// A typed line as bash runs it: a command after && only when the one before it exited 0, after ; always.
async function runLine(dir: string, line: string, setup: InitSetup, players: Players): Promise<Ran[]> {
  const parts = line.split(/( && |; )/u);
  const ran: Ran[] = [];
  for (let at = 0; at < parts.length; at += 2) {
    if (parts[at - 1] === ' && ' && ran.at(-1)?.code !== 0) break;
    ran.push(await runCommand(dir, parts[at] ?? '', setup, players));
  }
  return ran;
}

function show(screens: Row[][], ran: Ran): void {
  if (ran.clears) screens.push([]);
  screens.at(-1)?.push(...ran.lines.map((text, at) => ({ text, named: ran.named && at === 0 })));
}

/**
 * Plays a tape on a git copy of its fixture, as render-tapes does. `own` plays the commands only this tape types.
 * It takes the real brand, since the length of its names decides how wide a line gets.
 */
export async function playTape(tape: string, own: Players, more: InitSetup = {}): Promise<Played> {
  const { dir } = fixtureCopy(fixtureOf(tape));
  git(dir, 'init', '-q', '-b', 'main');
  commitFiles(dir, {}, { message: 'Start' });
  const tracked = linesOf(git(dir, 'ls-files'));
  const setup: InitSetup = { brand: BRAND, tracked, columns: SCREEN.columns, ...more };
  const screens: Row[][] = [[]];
  const runs: Ran[] = [];
  const waits: Wait[] = [];
  const typed: string[] = [];
  let line = '';
  let last: Ran[] = [];
  for (const [name, argument] of tapeCommands(tape)) {
    if (name === 'Type') line += filled(argument.slice(1, -1));
    if (name === 'Wait+Screen') waits.push({ pattern: argument.slice(1, -1), after: last });
    if (name !== 'Enter') continue;
    screens.at(-1)?.push({ text: `${PROMPT}${line}`, named: false });
    typed.push(line);
    last = await runLine(dir, line, setup, [...own, ...PLAYERS]);
    for (const ran of last) show(screens, ran);
    runs.push(...last);
    line = '';
  }
  screens.at(-1)?.push({ text: PROMPT, named: false });
  return { dir, screens, runs, waits, typed };
}

/** The rows a tape's screen may fill: all but one of those its frame holds, 23 in the shared height of 560. */
export function rowLimit(tape: string): number {
  const height = Number(/^Set Height (\d+)$/mu.exec(tapeText(tape))?.[1] ?? 560);
  const padding = 48;
  return Math.floor(((height - padding) / (560 - padding)) * (SCREEN.rows + 1)) - 1;
}

/** The rows a screen takes, a line past the frame's columns wrapping, but for the one with the project folder. */
export function rowsOf(screen: readonly Row[]): number {
  return screen.reduce(
    (rows, { text, named }) => rows + (named ? 1 : Math.max(1, Math.ceil(text.length / SCREEN.columns))),
    0,
  );
}

function seconds(duration: string): number {
  const [, amount, unit] = /^(\d+(?:\.\d+)?)(ms|s)$/u.exec(duration) ?? [];
  if (amount === undefined) throw new Error(`cannot read the tape's duration ${duration}`);
  return Number(amount) / (unit === 'ms' ? 1000 : 1);
}

/** The seconds a tape types and sleeps; render-tapes puts the shared settings first, so a speed it sets wins. */
export function typedAndSlept(tape: string): number {
  const commands = tapeCommands(tape);
  const rendered = `${tapeText('_settings')}\n${tapeText(tape)}`;
  const speed = [...rendered.matchAll(/^Set TypingSpeed (\S+)$/gmu)].at(-1)?.[1] ?? '';
  const typed = commands.filter(([name]) => name === 'Type').map(([, argument]) => argument.slice(1, -1));
  const slept = commands.filter(([name]) => name === 'Sleep').map(([, argument]) => seconds(argument));
  return filled(typed.join('')).length * seconds(speed) + slept.reduce((sum, time) => sum + time, 0);
}
