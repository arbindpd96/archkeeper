import { tmpdir } from 'node:os';
import path from 'node:path';
import type { DoctorFinding } from '../core/doctor/finding.js';
import { compareVersions, SEMVER } from '../core/version.js';
import { repositoryRoot } from '../hooks/runtime/git.js';
import { realOrUndefined } from '../hooks/runtime/project.js';
import { findProgram, runNodeTool, runProgram } from '../hooks/runtime/tools.js';
import { nodeVersionProblem } from './node-version.js';

const TIMEOUT_MS = 5_000;
/** The first Claude Code that reads AGENTS.md by itself, and the one the kit is made for (reference §11). */
const OLDEST_CLAUDE = '2.1.277';
const CURRENT_CLAUDE = '2.1.283';

/** The programs doctor starts besides git, injected so that no test starts the real `claude`. */
export interface Programs {
  /** The version of the program on PATH: undefined when there is none, null when it gives no version. */
  readonly version: (name: 'node' | 'claude') => string | null | undefined;
  /** Runs an installed hook's own samples: its exit code, or null when it did not finish. */
  readonly selfTest: (script: string) => number | null;
}

// Neither an update nor telemetry may come of asking Claude Code its version (ADR-0018).
function quietEnv(): NodeJS.ProcessEnv {
  return { ...process.env, DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' };
}

/**
 * The real programs for a project: found only on PATH, in no `node_modules` and not in the project's repository, and
 * started through the hooks' runner with 5 seconds each. A version manager picks its Node.js by folder, so `node` is
 * asked in the project, as the hooks run there; `claude` is asked in its own folder.
 */
export function programsFor(rootReal: string): Programs {
  const repository = repositoryRoot(rootReal) ?? rootReal;
  return {
    version: (name) => {
      const program = findProgram(name, repository);
      if (program === undefined) return undefined;
      if (realOrUndefined(program) === realOrUndefined(process.execPath)) return process.versions.node;
      const cwd = name === 'node' ? rootReal : path.dirname(program);
      const run = runProgram(program, ['--version'], { cwd, timeoutMs: TIMEOUT_MS, env: quietEnv() });
      const [word = ''] = run.status === 0 ? run.stdout.trim().split(/\s/, 1) : [];
      const version = word.replace(/^v/, '');
      return SEMVER.test(version) ? version : null;
    },
    selfTest: (script) => {
      const options = { cwd: tmpdir(), timeoutMs: TIMEOUT_MS };
      return runNodeTool(path.join(rootReal, ...script.split('/')), ['--self-test'], options).status;
    },
  };
}

function machine(
  id: string,
  severity: DoctorFinding['severity'],
  words: Pick<DoctorFinding, 'problem' | 'why' | 'fix'>,
): DoctorFinding[] {
  return [{ id, severity, file: null, line: null, ...words, local: true }];
}

/** INS-01: the Node.js on PATH, which runs the hooks. */
export function nodeFindings(version: string | null | undefined): DoctorFinding[] {
  const why =
    'Claude Code starts each kit hook with the node on PATH, and goes on without a hook that fails.';
  const fix = 'install a supported LTS release from https://nodejs.org, and check node --version here.';
  if (version === undefined) {
    const problem = 'doctor found no node on PATH outside this repository.';
    return machine('INS-01', 'warn', { problem, why, fix });
  }
  if (version === null) {
    const problem = 'the node on PATH gave no version, so it is not checked.';
    return machine('INS-01', 'info', { problem, why, fix });
  }
  const [problem] = nodeVersionProblem(version)?.split('\n') ?? [];
  return problem === undefined ? [] : machine('INS-01', 'error', { problem, why, fix });
}

/** INS-02: the Claude Code version, where `claude` is on PATH. */
export function claudeFindings(version: string | null | undefined): DoctorFinding[] {
  const fix = 'run claude update.';
  if (typeof version !== 'string') {
    const found = version === null ? 'the claude on PATH gave no version' : 'doctor found no claude on PATH';
    const problem = `${found}, so the version of Claude Code is not checked.`;
    const why = `the kit needs ${OLDEST_CLAUDE} or later.`;
    return machine('INS-02', 'info', { problem, why, fix: 'run claude --version yourself.' });
  }
  if (compareVersions(version, OLDEST_CLAUDE) < 0) {
    const problem = `this is Claude Code ${version}, but the kit needs ${OLDEST_CLAUDE} or later.`;
    return machine('INS-02', 'error', { problem, why: 'an older one never reads AGENTS.md by itself.', fix });
  }
  if (compareVersions(version, CURRENT_CLAUDE) >= 0) return [];
  const problem = `this is Claude Code ${version}; the kit is made for ${CURRENT_CLAUDE} or later.`;
  return machine('INS-02', 'warn', { problem, why: 'its settings and hooks may work otherwise there.', fix });
}
