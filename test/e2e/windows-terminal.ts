import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import path from 'node:path';
import { TerminalScreen } from './terminal-screen.js';

/** The text to wait for, and the keys to type then. */
export type Step = readonly [text: string, keys: string];

/** What to type, and how: `slow` reads as a slow terminal does, a few hundred bytes and then a pause. */
export interface Plan {
  readonly steps: readonly Step[];
  readonly slow: boolean;
  /** 100 unless given, as in the Python driver. */
  readonly columns?: number;
}

/** What a driver saw: how the program ended, whether it went quiet, and all it printed without its colours. */
export interface Seen {
  readonly code: number | null;
  readonly stalled: boolean;
  readonly unanswered: readonly string[];
  readonly colour: boolean;
  readonly text: string;
}

/** The same with every byte that Windows sent, for a closer look. */
export interface SeenOnWindows extends Seen {
  readonly raw: string;
}

const BRIDGE = path.join(import.meta.dirname, 'fixtures/windows-terminal.ps1');
const ROWS = 50;
const COLUMNS = 100;
const QUIET_MS = 15_000;
/** PowerShell first compiles the bridge, which a busy machine does slowly. */
const START_MS = 60_000;

/** What Windows may ask the terminal before it goes on, and what one answers: what it is, and where its cursor is. */
const QUESTIONS: readonly Step[] = [
  ['\u001b[c', '\u001b[?61;6;7;22;23;24;28;32;42c'],
  ['\u001b[6n', '\u001b[1;1R'],
];

/** One argument as Windows programs split their command line: backslashes count only before a quote. */
function quoted(argument: string): string {
  if (argument !== '' && !/[\s"]/.test(argument)) return argument;
  return `"${argument.replaceAll(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`;
}

/** A command line that Windows splits into exactly these arguments. */
export function commandLine(command: readonly string[]): string {
  return command.map(quoted).join(' ');
}

/** The program and arguments that open a pseudo-console and run a command line in it. */
export function bridge(line: string, { slow, columns = COLUMNS }: Plan): [file: string, args: string[]] {
  const script = ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', BRIDGE];
  const words = [Buffer.from(line).toString('base64'), String(columns), String(ROWS), slow ? 'slow' : 'fast'];
  return ['powershell.exe', [...script, ...words]];
}

/** Types each step's keys once its text stands on the screen, as the Python driver does on Linux and macOS. */
export function play(
  child: ChildProcessWithoutNullStreams,
  plan: Plan,
  quietMs = QUIET_MS,
): Promise<SeenOnWindows> {
  const screen = new TerminalScreen(plan.columns ?? COLUMNS, ROWS);
  const left = [...plan.steps];
  let [raw, errors, stalled] = ['', '', false];
  const quiet = (): void => {
    stalled = true;
    child.kill();
  };
  let timer = setTimeout(quiet, Math.max(START_MS, quietMs));
  child.stderr.setEncoding('utf8').on('data', (text: string) => (errors += text));
  // The program may end before it reads the last key, which then breaks the pipe.
  child.stdin.on('error', () => undefined);
  child.stdout.setEncoding('utf8').on('data', (text: string) => {
    clearTimeout(timer);
    timer = setTimeout(quiet, quietMs);
    raw += text;
    screen.write(text);
    for (const [question, answer] of QUESTIONS) if (text.includes(question)) child.stdin.write(answer);
    const [next] = left;
    if (next === undefined || !screen.text().includes(next[0])) return;
    left.shift();
    child.stdin.write(next[1]);
  });
  return new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', () => {
      clearTimeout(timer);
      const code = /^exit:(\d+)\s*$/m.exec(errors)?.[1];
      if (code === undefined && !stalled) reject(new Error(`The pseudo-console did not start: ${errors}`));
      resolve({
        code: code === undefined ? null : Number(code),
        stalled,
        unanswered: left.map(([text]) => text),
        colour: raw.includes('\u001b[38;'),
        text: screen.text(),
        raw,
      });
    });
  });
}
