import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND, type Brand } from '../src/core/brand.js';
import { commitFiles, fixtureCopy, git, REPO_ROOT, writeFiles } from './helpers.js';
import { type InitSetup, runInit, runUninstall, runUpdate } from './init-helpers.js';
import { edit, read } from './update-helpers.js';

const TAPES = path.join(REPO_ROOT, 'docs/media/tapes');
const TAPE = readFileSync(path.join(TAPES, 'lifecycle.tape'), 'utf8');
// render-tapes puts the shared settings in front of the tape, so a TypingSpeed the tape sets wins.
const RENDERED = `${readFileSync(path.join(TAPES, '_settings.tape'), 'utf8')}\n${TAPE}`;
// The frame: 1100×560 in JetBrains Mono 16 holds 23 rows of 100 columns on the CI renderer (docs/mistakes.md,
// 2026-11-15). A screen fills 22 of them at most, and VHS's bash prompt, `> `, starts each line typed.
const SCREEN = { rows: 22, columns: 100 };
const PROMPT = '> ';
// The GIF's cap is 20 s, and the three runs and VHS's start take some of it.
const MAX_TYPED_AND_SLEPT = 18;
const PERL_EDIT = /^perl -pi -e 's\/([^/]+)\/([^/]*)\/' (\S+)$/u;
const RUNNERS: Readonly<Record<string, typeof runInit>> = {
  init: runInit,
  update: runUpdate,
  uninstall: runUninstall,
};

/** One command of a typed line: what it printed, stdout then stderr, and its exit code. */
interface Ran {
  readonly command: string;
  readonly code: number;
  readonly lines: readonly string[];
  /** A kit command's first line names the project folder: a short /tmp path on the renderer, a longer one here. */
  readonly named: boolean;
  readonly clears: boolean;
}

interface Row {
  readonly text: string;
  readonly typed: boolean;
}

interface Wait {
  readonly pattern: string;
  /** What the line typed just before the wait printed. */
  readonly after: readonly Ran[];
}

interface Played {
  readonly screens: readonly (readonly Row[])[];
  readonly runs: readonly Ran[];
  readonly waits: readonly Wait[];
  readonly typed: readonly string[];
  /** `git status --porcelain` and AGENTS.md once the tape has played. */
  readonly status: string;
  readonly agents: string;
}

function filled(text: string): string {
  return text.replace(/\{\{brand\.(\w+)\}\}/gu, (match, key: string) => {
    const value: unknown = BRAND[key as keyof Brand];
    if (typeof value !== 'string') throw new Error(`lifecycle.tape: ${match} names no brand string`);
    return value;
  });
}

// The tape's commands in order, each as its name (a speed such as @10ms left off) and its argument.
function tapeCommands(): (readonly [name: string, argument: string])[] {
  return TAPE.split('\n')
    .filter((line) => line.trim() !== '' && !line.startsWith('#'))
    .map((line) => {
      const [name = '', ...argument] = line.split(' ');
      return [name.replace(/@\S+$/u, ''), argument.join(' ')] as const;
    });
}

function linesOf(text: string): string[] {
  return text === '' ? [] : text.replace(/\n$/u, '').split('\n');
}

function ranOf(command: string, lines: readonly string[] = [], more: Partial<Ran> = {}): Ran {
  return { command, code: 0, lines, named: false, clears: false, ...more };
}

async function runKit(
  dir: string,
  [command, name = '', args = '']: RegExpExecArray,
  setup: InitSetup,
): Promise<Ran> {
  const run = RUNNERS[name];
  if (run === undefined) throw new Error(`lifecycle.tape runs ${name}, which is not a kit command`);
  const result = await run(dir, args.split(' '), setup);
  const lines = [...linesOf(result.stdout), ...linesOf(result.stderr)];
  return ranOf(command, lines, { code: result.code, named: true });
}

// perl -pi -e 's/from/to/' replaces the first match on each line of the file, in place.
function perlEdit(dir: string, [command, from = '', to = '', file = '']: RegExpExecArray): Ran {
  const pattern = new RegExp(from, 'u');
  edit(dir, file, (text) =>
    text
      .split('\n')
      .map((line) => line.replace(pattern, to))
      .join('\n'),
  );
  return ranOf(command);
}

function echoInto(dir: string, [command, text = '', file = '']: RegExpExecArray): Ran {
  writeFiles(dir, { [file]: `${text}\n` });
  return ranOf(command);
}

type Player = (dir: string, match: RegExpExecArray, setup: InitSetup) => Ran | Promise<Ran>;

// What the tape's shell runs: the kit in-process, the user's edits as perl and echo make them, and git itself.
const PLAYERS: readonly (readonly [RegExp, Player])[] = [
  [/^clear$/u, (_dir, [command]) => ranOf(command, [], { clears: true })],
  [/^git status --short$/u, (dir, [command]) => ranOf(command, linesOf(git(dir, 'status', '--short')))],
  [new RegExp(`^${BRAND.binName} (init|update|uninstall) (.+)$`, 'u'), runKit],
  [PERL_EDIT, perlEdit],
  [/^echo '([^']*)' > (\S+)$/u, echoInto],
];

async function runCommand(dir: string, command: string, setup: InitSetup): Promise<Ran> {
  for (const [pattern, player] of PLAYERS) {
    const match = pattern.exec(command);
    if (match !== null) return player(dir, match, setup);
  }
  throw new Error(`lifecycle.tape runs ${command}, which this test cannot play; add it to PLAYERS`);
}

// A typed line as bash runs it: a command after && only when the one before it exited 0, after ; always.
async function runLine(dir: string, line: string, setup: InitSetup): Promise<Ran[]> {
  const parts = line.split(/( && |; )/u);
  const ran: Ran[] = [];
  for (let at = 0; at < parts.length; at += 2) {
    if (parts[at - 1] === ' && ' && ran.at(-1)?.code !== 0) break;
    ran.push(await runCommand(dir, parts[at] ?? '', setup));
  }
  return ran;
}

// Plays the tape on a git copy of ts-app, as render-tapes makes one, keeping each screen from one clear to the next.
async function play(): Promise<Played> {
  const { dir } = fixtureCopy('ts-app');
  git(dir, 'init', '-q', '-b', 'main');
  commitFiles(dir, {}, { message: 'Start' });
  // The real brand, whose names set the widths the renderer shows, and the files git tracks in the copy.
  const setup: InitSetup = { brand: BRAND, tracked: linesOf(git(dir, 'ls-files')) };
  let screen: Row[] = [];
  const screens = [screen];
  const runs: Ran[] = [];
  const waits: Wait[] = [];
  const typed: string[] = [];
  let line = '';
  let last: Ran[] = [];
  for (const [name, argument] of tapeCommands()) {
    if (name === 'Type') line += filled(argument.slice(1, -1));
    if (name === 'Wait+Screen') waits.push({ pattern: argument.slice(1, -1), after: last });
    if (name !== 'Enter') continue;
    screen.push({ text: `${PROMPT}${line}`, typed: true });
    typed.push(line);
    last = await runLine(dir, line, setup);
    for (const ran of last) {
      if (ran.clears) {
        screen = [];
        screens.push(screen);
      }
      screen.push(...ran.lines.map((text) => ({ text, typed: false })));
    }
    runs.push(...last);
    line = '';
  }
  screen.push({ text: PROMPT, typed: true });
  const status = git(dir, 'status', '--porcelain', '--untracked-files=all');
  return { screens, runs, waits, typed, status, agents: read(dir, 'AGENTS.md') };
}

let playing: Promise<Played> | undefined;

// The tape plays once, in whichever test asks first; each check reads what that run printed and left behind.
function played(): Promise<Played> {
  playing ??= play();
  return playing;
}

// Rows a screen takes: a typed line wraps past the frame's columns; a printed line takes one, as the checks below
// hold every one but the project folder's, which is short on the renderer.
function rowsOf(screen: readonly Row[]): number {
  return screen.reduce(
    (rows, row) => rows + (row.typed ? Math.ceil(row.text.length / SCREEN.columns) : 1),
    0,
  );
}

function commandOf(runs: readonly Ran[], command: string): Ran {
  const found = runs.find((ran) => ran.command === `${BRAND.binName} ${command}`);
  if (found === undefined) throw new Error(`lifecycle.tape never runs ${command}`);
  return found;
}

function seconds(duration: string): number {
  const [, amount, unit] = /^(\d+(?:\.\d+)?)(ms|s)$/u.exec(duration) ?? [];
  if (amount === undefined) throw new Error(`lifecycle.tape: cannot read the duration ${duration}`);
  return Number(amount) / (unit === 'ms' ? 1000 : 1);
}

describe('lifecycle.tape shows update and uninstall within its frame (#40, #41)', () => {
  it('holds each screen, from one clear to the next, to 22 rows: the lines typed, the output and the prompt', async () => {
    const { screens } = await played();
    expect(screens).toHaveLength(3);
    for (const screen of screens) {
      const shown = screen.map((row) => row.text).join('\n');
      expect(rowsOf(screen), shown).toBeLessThanOrEqual(SCREEN.rows);
    }
  });

  it("fits every line in 100 columns: each typed with the prompt, and each printed but a kit command's first", async () => {
    const { runs, typed } = await played();
    const printed = runs.flatMap((ran) => (ran.named ? ran.lines.slice(1) : ran.lines));
    const shown = [...typed.map((line) => `${PROMPT}${line}`), ...printed];
    expect(shown.filter((line) => line.length > SCREEN.columns)).toEqual([]);
  });

  it('waits each time for one line its command prints once done, within 100 columns, and for no typed text', async () => {
    const { runs, waits, typed } = await played();
    const printed = runs.flatMap((ran) => ran.lines);
    expect(waits).toHaveLength(3);
    for (const wait of waits) {
      const pattern = new RegExp(wait.pattern, 'u');
      const matching = printed.filter((line) => pattern.test(line));
      expect(matching, wait.pattern).toHaveLength(1);
      // After the run's Done line, so the Sleep that follows the wait shows all that the command printed.
      const after = wait.after.flatMap((ran) => ran.lines);
      const done = after.findIndex((line) => line.startsWith('Done.'));
      expect(done, `${wait.pattern}: its command printed no Done line`).toBeGreaterThanOrEqual(0);
      expect(after.indexOf(matching[0] ?? ''), wait.pattern).toBeGreaterThan(done);
      expect(matching[0]?.length).toBeLessThanOrEqual(SCREEN.columns);
      expect(
        typed.filter((line) => pattern.test(line)),
        wait.pattern,
      ).toEqual([]);
    }
  });

  it('runs update, which keeps the edited block, lists the sidecar it writes, asks no restart and exits 2', async () => {
    const update = commandOf((await played()).runs, 'update --yes');
    const sidecar = `AGENTS.md${BRAND.sidecarSuffix}`;
    expect(update.code).toBe(2);
    expect(update.lines).toContain(
      `  conflict  AGENTS.md: kept as it is; the kit version goes to ${sidecar}`,
    );
    expect(update.lines).toContain(`  ${sidecar}`);
    expect(update.lines.join('\n')).not.toContain('Restart Claude Code');
  });

  it('runs uninstall, which leaves only AGENTS.md, its edited block kept, and README.md untracked', async () => {
    const { runs, status, agents } = await played();
    const [, from = '', to = ''] = runs.map((ran) => PERL_EDIT.exec(ran.command)).find(Boolean) ?? [];
    expect(commandOf(runs, 'uninstall --yes').code).toBe(2);
    expect(status).toBe('?? AGENTS.md\n?? README.md\n');
    expect(agents.match(/:begin [\w-]+/gu)).toEqual([':begin agent-rules']);
    expect([from, to]).not.toContain('');
    expect(agents).toContain(to);
    expect(agents).not.toContain(from);
  });

  it('types and sleeps for at most 18 s, so the GIF, with its three runs, stays within the 20 s cap', () => {
    const commands = tapeCommands();
    const speed = [...RENDERED.matchAll(/^Set TypingSpeed (\S+)$/gmu)].at(-1)?.[1] ?? '';
    const typed = commands.filter(([name]) => name === 'Type').map(([, argument]) => argument.slice(1, -1));
    const slept = commands.filter(([name]) => name === 'Sleep').map(([, argument]) => seconds(argument));
    const typing = filled(typed.join('')).length * seconds(speed);
    expect(typing + slept.reduce((sum, time) => sum + time, 0)).toBeLessThanOrEqual(MAX_TYPED_AND_SLEPT);
  });
});
