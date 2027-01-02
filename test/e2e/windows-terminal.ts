import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import path from 'node:path';
import { COLUMNS, type Driven, type Plan, ROWS, type Step } from './terminal-run.js';
import { TerminalScreen } from './terminal-screen.js';

const BRIDGE = path.join(import.meta.dirname, 'fixtures/windows-terminal.ps1');
const QUIET_MS = 15_000;
/** PowerShell first compiles the bridge, which a busy machine does slowly. */
const START_MS = 60_000;
/** How long a program may print, counted from its first sign. */
const LIMIT_SECONDS = 40;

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

// On Windows only taskkill also ends what the program started.
function end(child: ChildProcessWithoutNullStreams): void {
  const kill = (): boolean => child.kill('SIGKILL');
  if (process.platform !== 'win32') {
    kill();
    return;
  }
  const args = ['/pid', String(child.pid), '/t', '/f'];
  spawn('taskkill', args, { stdio: 'ignore' }).on('error', kill).on('close', kill);
}

/** Why the driver ended a program: silence, no end to its output, or a screen it cannot lay out. */
type Why = 'stalled' | 'endless' | 'unreadable';

/** One program in the console: reads its screen, types a plan's keys, and ends it when it goes quiet or never ends. */
class Player {
  readonly #child: ChildProcessWithoutNullStreams;
  readonly #screen: TerminalScreen;
  readonly #left: Step[];
  readonly #limitMs: number;
  readonly #answered = new Map<string, number>();
  /** The next text stood there before its turn came, so it counts only once it was gone. */
  #isOld = false;
  #ended: Why | undefined;
  #quiet: NodeJS.Timeout | undefined;
  #limit: NodeJS.Timeout | undefined;
  raw = '';

  constructor(child: ChildProcessWithoutNullStreams, { steps, columns = COLUMNS, limit }: Plan) {
    this.#child = child;
    this.#screen = new TerminalScreen(columns, ROWS);
    this.#left = [...steps];
    this.#limitMs = (limit ?? LIMIT_SECONDS) * 1000;
  }

  waitFor(ms: number): void {
    clearTimeout(this.#quiet);
    this.#quiet = setTimeout(() => {
      this.stop('stalled');
    }, ms);
  }

  read(text: string): void {
    this.#limit ??= setTimeout(() => {
      this.stop('endless');
    }, this.#limitMs);
    this.raw += text;
    this.#screen.write(text);
    this.#answerWindows();
    this.#type();
  }

  report(code: number | null): Driven {
    const [stalled, endless] = [this.#ended === 'stalled', this.#ended === 'endless'];
    return {
      code: this.wasStopped ? null : code,
      stalled,
      endless,
      unanswered: this.#left.map(([text]) => text),
      raw: this.raw,
    };
  }

  get wasStopped(): boolean {
    return this.#ended !== undefined;
  }

  clear(): void {
    clearTimeout(this.#quiet);
    clearTimeout(this.#limit);
  }

  stop(why: Why): void {
    this.clear();
    this.#ended ??= why;
    end(this.#child);
  }

  // A question may come in two pieces, so it is looked for in all that came since the last answer.
  #answerWindows(): void {
    for (const [question, answer] of QUESTIONS) {
      const at = this.raw.indexOf(question, this.#answered.get(question) ?? 0);
      if (at === -1) continue;
      this.#answered.set(question, at + question.length);
      this.#child.stdin.write(answer);
    }
  }

  #type(): void {
    const [next] = this.#left;
    if (next === undefined) return;
    const text = this.#screen.text();
    const stands = text.includes(next[0]);
    if (!stands) this.#isOld = false;
    if (!stands || this.#isOld) return;
    this.#left.shift();
    this.#isOld = text.includes(this.#left[0]?.[0] ?? '');
    this.#child.stdin.write(next[1]);
  }
}

/** Types each step's keys once its text stands on the screen, as the Python driver does on Linux and macOS. */
export function play(child: ChildProcessWithoutNullStreams, plan: Plan, quietMs = QUIET_MS): Promise<Driven> {
  const player = new Player(child, plan);
  let errors = '';
  player.waitFor(Math.max(START_MS, quietMs));
  child.stderr.setEncoding('utf8').on('data', (text: string) => (errors += text));
  // The program may end before it reads the last key, which then breaks the pipe.
  child.stdin.on('error', () => undefined);
  return new Promise((resolve, reject) => {
    child.stdout.setEncoding('utf8').on('data', (text: string) => {
      if (player.wasStopped) return;
      player.waitFor(quietMs);
      try {
        player.read(text);
      } catch (error) {
        player.stop('unreadable');
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
    child.on('error', reject);
    child.on('close', () => {
      player.clear();
      const code = /^exit:(\d+)\s*$/m.exec(errors)?.[1];
      if (code === undefined && !player.wasStopped) {
        reject(new Error(`The pseudo-console did not start: ${errors}`));
      }
      resolve(player.report(code === undefined ? null : Number(code)));
    });
  });
}
