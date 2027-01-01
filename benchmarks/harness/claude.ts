import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import type { Credential } from './credential.js';
import { leakIn } from './leaks.js';
import type { Scenario, Session } from './types.js';

const MINUTE_MS = 60_000;
const SESSION_MINUTES = 20;
const MAX_OUTPUT_BYTES = 256 * 1024 * 1024;
const MAX_TURNS = 40;

/** How long a live benchmark may take. The workflow's step and job limits must leave room above it. */
export const LIVE_MINUTES = 320;

/** What every live run of a benchmark shares. */
export interface LiveSettings {
  readonly credential: Credential;
  readonly model: string;
  readonly perRunUsd: number;
  /** The program and its first arguments; tests put a stand-in here. */
  readonly command?: readonly [string, ...string[]];
  readonly timeoutMs?: number;
}

/** Starts the clock of a live benchmark: the answer turns true once two full sessions no longer fit. */
export function liveClock(now: () => number = Date.now): () => boolean {
  const lastStart = now() + (LIVE_MINUTES - 2 * SESSION_MINUTES) * MINUTE_MS;
  return () => now() > lastStart;
}

/** The arguments of one headless run, the same in both arms; the prompt goes in on stdin. */
export function claudeArgs(scenario: Scenario, { model, perRunUsd }: LiveSettings): string[] {
  return [
    '-p',
    ...['--output-format', 'stream-json', '--verbose', '--include-hook-events'],
    ...['--model', model],
    ...['--max-budget-usd', String(perRunUsd), '--max-turns', String(MAX_TURNS)],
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

/** Runs the scenario's prompt in Claude Code. The key or token reaches only that program's environment. */
export function claudeSession(settings: LiveSettings): Session {
  const [program, ...first] = settings.command ?? ['claude'];
  return ({ scenario, project }) => {
    const run = spawnSync(program, [...first, ...claudeArgs(scenario, settings)], {
      cwd: project.dir,
      input: scenario.prompt,
      encoding: 'utf8',
      timeout: settings.timeoutMs ?? SESSION_MINUTES * MINUTE_MS,
      killSignal: 'SIGKILL',
      maxBuffer: MAX_OUTPUT_BYTES,
      env: {
        ...project.env,
        [settings.credential.variable]: settings.credential.value,
        CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '1',
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      },
    });
    return {
      stream: printed(run.stdout),
      problem: safeText(printed(run.stderr).trim(), settings.credential),
      killed: killedBy(run),
      exitCode: run.status ?? undefined,
    };
  };
}
