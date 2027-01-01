import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import type { Credential } from './credential.js';
import { leakIn } from './leaks.js';
import type { Session, SessionRequest } from './types.js';

const MINUTE_MS = 60_000;
const SESSION_MINUTES = 20;
const MAX_OUTPUT_BYTES = 256 * 1024 * 1024;
const MAX_TURNS = 40;

/** How long a live benchmark may take. The workflow's step and job limits must leave room above it. */
export const LIVE_MINUTES = 320;

/** What every live session of a benchmark shares. */
export interface LiveSettings {
  readonly credential: Credential;
  readonly model: string;
  /** The program and its first arguments; tests put a stand-in here. */
  readonly command?: readonly [string, ...string[]];
  readonly timeoutMs?: number;
}

/** Starts the clock of a live benchmark: the answer turns true once this many full sessions no longer fit. */
export function liveClock(now: () => number = Date.now): (sessions: number) => boolean {
  const end = now() + LIVE_MINUTES * MINUTE_MS;
  return (sessions) => now() > end - sessions * SESSION_MINUTES * MINUTE_MS;
}

/** The arguments of one headless session, the same in both arms; the prompt goes in on stdin. */
export function claudeArgs({ scenario, capUsd }: SessionRequest, model: string): string[] {
  return [
    '-p',
    ...['--output-format', 'stream-json', '--verbose', '--include-hook-events'],
    ...['--model', model],
    ...['--max-budget-usd', String(capUsd), '--max-turns', String(MAX_TURNS)],
    ...['--setting-sources', 'project', '--strict-mcp-config', '--no-session-persistence'],
    ...['--permission-mode', 'dontAsk'],
    ...(scenario.allowedTools.length > 0 ? ['--allowedTools', ...scenario.allowedTools] : []),
  ];
}

// A program that could not start, ran out of time or printed too much has an error; one killed from outside a signal.
function killedBy({ error, signal }: SpawnSyncReturns<string>): string | undefined {
  if (error !== undefined) return (error as NodeJS.ErrnoException).code ?? 'unknown error';
  return signal ?? undefined;
}

// Node.js types a program's output as a string, but it is null when the program could not start.
const printed = (output: string | null): string => output ?? '';

function safeText(text: string, { value, called }: Credential): string | undefined {
  if (text === '') return undefined;
  const leak = leakIn(JSON.stringify(text), value, called);
  return leak === undefined ? text : `hidden, since it holds ${leak}`;
}

/** Types one request into a new session of Claude Code. The key or token reaches only that program's environment. */
export function claudeSession({ credential, model, command, timeoutMs }: LiveSettings): Session {
  const [program, ...first] = command ?? ['claude'];
  return (request) => {
    const run = spawnSync(program, [...first, ...claudeArgs(request, model)], {
      cwd: request.project.dir,
      input: request.prompt,
      encoding: 'utf8',
      timeout: timeoutMs ?? SESSION_MINUTES * MINUTE_MS,
      killSignal: 'SIGKILL',
      maxBuffer: MAX_OUTPUT_BYTES,
      env: {
        ...request.project.env,
        [credential.variable]: credential.value,
        // Claude Code's own notes stay on in both arms, so that the arm without the kit has what people have.
        CLAUDE_CODE_DISABLE_AUTO_MEMORY: '0',
        CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '1',
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      },
    });
    return {
      stream: printed(run.stdout),
      problem: safeText(printed(run.stderr).trim(), credential),
      killed: killedBy(run),
      exitCode: run.status ?? undefined,
    };
  };
}
