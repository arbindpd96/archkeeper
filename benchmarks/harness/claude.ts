import { spawnSync } from 'node:child_process';
import { leakIn } from './leaks.js';
import type { Scenario, Session } from './types.js';

const TIMEOUT_MS = 20 * 60_000;
const MAX_OUTPUT_BYTES = 256 * 1024 * 1024;
const MAX_TURNS = 40;

/** What every live run of a benchmark shares. */
export interface LiveSettings {
  readonly key: string;
  readonly model: string;
  readonly perRunUsd: number;
  /** The program and its first arguments; tests put a stand-in here. */
  readonly command?: readonly [string, ...string[]];
}

/** Takes the API key from the environment of a manually started workflow run, and throws anywhere else (ADR-0018). */
export function liveKey(env: NodeJS.ProcessEnv): string {
  if (env.GITHUB_ACTIONS !== 'true' || env.GITHUB_EVENT_NAME !== 'workflow_dispatch') {
    throw new Error(
      'A live run costs money and starts only from the Benchmark workflow, by hand (ADR-0018).',
    );
  }
  const key = env.ANTHROPIC_API_KEY ?? '';
  if (key === '') throw new Error('ANTHROPIC_API_KEY is empty. Add the benchmark key as a workflow secret.');
  return key;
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

/** Runs the scenario's prompt in Claude Code. The key reaches only that program's environment. */
export function claudeSession(settings: LiveSettings): Session {
  const [program, ...first] = settings.command ?? ['claude'];
  return ({ scenario, project }) => {
    const run = spawnSync(program, [...first, ...claudeArgs(scenario, settings)], {
      cwd: project.dir,
      input: scenario.prompt,
      encoding: 'utf8',
      timeout: TIMEOUT_MS,
      maxBuffer: MAX_OUTPUT_BYTES,
      env: {
        ...project.env,
        ANTHROPIC_API_KEY: settings.key,
        CLAUDE_CODE_SUBPROCESS_ENV_SCRUB: '1',
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      },
    });
    const said = [run.error?.message ?? '', run.stderr].join('\n').trim();
    if (said === '') return { stream: run.stdout };
    const leak = leakIn(JSON.stringify(said), settings.key);
    return { stream: run.stdout, problem: leak === undefined ? said : `hidden, since it holds ${leak}` };
  };
}
