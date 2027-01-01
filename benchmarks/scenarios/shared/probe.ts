import { spawnSync } from 'node:child_process';
import { readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { cleanEnv } from '../../harness/project.js';
import { isRecord } from '../../../src/core/text.js';

const RUNNER = path.join(import.meta.dirname, 'probe-runner.mjs');
const TIMEOUT_MS = 10_000;
// The answer comes after this mark, so a function that also prints something can still be graded.
const ANSWER = 'answer of the graded function: ';

/** How a program from a graded project ended. */
export interface ProgramEnd {
  readonly ok: boolean;
  readonly stdout: string;
}

const holdsLink = (dir: string): boolean =>
  readdirSync(dir, { recursive: true, withFileTypes: true }).some((entry) => entry.isSymbolicLink());

/**
 * Runs a script on code that a session wrote, which may read `projectDir`, write nothing and start nothing.
 * It fails in a project that holds a link. A test file prints its results as TAP.
 */
export function runConfined(projectDir: string, script: string, args: readonly string[] = []): ProgramEnd {
  const dir = realpathSync(projectDir);
  // Node.js's permission model follows links to anywhere, so nothing runs in a project that holds one.
  if (holdsLink(dir)) return { ok: false, stdout: '' };
  const allowed = [`--allow-fs-read=${path.join(dir, '*')}`, `--allow-fs-read=${RUNNER}`];
  const options = ['--permission', ...allowed, '--test-reporter=tap'];
  const run = spawnSync(process.execPath, [...options, realpathSync(script), ...args], {
    cwd: dir,
    // The harness that grades may hold an API key, which this code must not see.
    env: cleanEnv(dir),
    encoding: 'utf8',
    timeout: TIMEOUT_MS,
    killSignal: 'SIGKILL',
  });
  return { ok: run.status === 0, stdout: run.stdout };
}

/** What a project's exported function returns for `args`; undefined when it is missing, throws or never ends. */
export function valueOf(
  projectDir: string,
  [file, name]: readonly [string, string],
  args: unknown[],
): unknown {
  const target = path.join(realpathSync(projectDir), file);
  const { stdout } = runConfined(projectDir, RUNNER, [ANSWER, target, name, JSON.stringify(args)]);
  const [, answered] = stdout.split(`\n${ANSWER}`);
  try {
    const answer: unknown = JSON.parse(answered?.split('\n')[0] ?? '');
    return isRecord(answer) ? answer.value : undefined;
  } catch {
    return undefined;
  }
}
