import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { DoctorFinding } from '../core/doctor/finding.js';
import { compareVersions, SEMVER } from '../core/version.js';
import { repositoryRoot, trustedPath } from '../hooks/runtime/git.js';
import { realOrUndefined } from '../hooks/runtime/project.js';
import { findProgram, runNodeTool, runProgram, type ToolRun } from '../hooks/runtime/tools.js';
import { nodeVersionProblem } from './node-version.js';
import { readFileBytes } from './project-files.js';

const TIMEOUT_MS = 5_000;
/** What all the programs doctor starts, but git, may take together. */
const BUDGET_MS = 10_000;
/** Far more than a version manager's script holds, and far less than a Node.js. */
const SHIM_BYTES = 1_000_000;
/** The first Claude Code that reads AGENTS.md by itself, and the one the kit is made for (reference §11). */
const OLDEST_CLAUDE = '2.1.277';
const CURRENT_CLAUDE = '2.1.283';

/**
 * Why doctor has no version of a program: PATH holds `none`; the only one is `untrusted`, in the repository, a
 * `node_modules` or a relative folder; it is there but `unasked`, since it is a script that starts another program; or
 * it was asked and stayed `silent`.
 */
export interface NoVersion {
  readonly without: 'none' | 'untrusted' | 'unasked' | 'silent';
}

/** The programs doctor starts besides git, injected so that no test starts the real `claude`. */
export interface Programs {
  readonly version: (name: 'node' | 'claude') => string | NoVersion;
  /** Runs an installed hook's own samples: its exit code, or null when it did not finish. */
  readonly selfTest: (script: string) => number | null;
}

// A program doctor starts may start others by name, such as `env node` or git, so it gets the PATH git gets.
function envWith(folders: string): NodeJS.ProcessEnv {
  const kept = Object.entries(process.env).filter(([name]) => !/^path$/i.test(name));
  return { ...Object.fromEntries(kept), PATH: folders };
}

// Neither an update nor telemetry may come of asking Claude Code its version (ADR-0018).
const QUIET = { DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' };

// A version manager's `node` is a script, or a link to the manager, that picks a Node.js by folder: in the project's a
// file of the project may name the program it runs, and in any other folder it answers for another Node.js. One that
// cannot be read may be such a script too.
function isShim(real: string): boolean {
  if (!/^node(?:js)?-?[\d.]*(?:\.exe)?$/i.test(path.basename(real))) return true;
  try {
    return readFileBytes(real, SHIM_BYTES)?.toString('latin1', 0, 2) === '#!';
  } catch {
    return true;
  }
}

function whyNone(name: string, rootReal: string, folders: string): NoVersion {
  const isWindows = process.platform === 'win32';
  const holds = (pathValue: string, file: string): boolean =>
    pathValue
      .split(path.delimiter)
      .some((entry) => existsSync(path.resolve(rootReal, entry.replaceAll('"', ''), file)));
  if (isWindows && holds(folders, `${name}.cmd`)) return { without: 'unasked' };
  const isThere = holds(process.env.PATH ?? '', isWindows ? `${name}.exe` : name);
  return { without: isThere ? 'untrusted' : 'none' };
}

/**
 * The real programs for a project: found only on PATH, in no `node_modules` and not in the project's repository,
 * started outside the project through the hooks' runner with a PATH of such folders only, with 5 seconds each and
 * `budgetMs` in all from the first. A version manager's `node` is not started.
 */
export function programsFor(rootReal: string, budgetMs = BUDGET_MS): Programs {
  const repository = repositoryRoot(rootReal) ?? rootReal;
  const folders = trustedPath(repository);
  const env = envWith(folders);
  let deadline: number | undefined;
  const run = (start: (timeoutMs: number) => ToolRun): ToolRun | undefined => {
    deadline ??= Date.now() + budgetMs;
    const timeoutMs = Math.min(deadline - Date.now(), TIMEOUT_MS);
    return timeoutMs > 0 ? start(timeoutMs) : undefined;
  };
  return {
    version: (name) => {
      const program = findProgram(name, repository, folders);
      if (program === undefined) return whyNone(name, rootReal, folders);
      const real = realOrUndefined(program) ?? program;
      if (real === realOrUndefined(process.execPath)) return process.versions.node;
      if (name === 'node' && isShim(real)) return { without: 'unasked' };
      const options = { cwd: path.dirname(program), env: { ...env, ...QUIET } };
      const ran = run((timeoutMs) => runProgram(program, ['--version'], { ...options, timeoutMs }));
      const [word = ''] = ran?.status === 0 ? ran.stdout.trim().split(/\s/, 1) : [];
      const version = word.replace(/^v/, '');
      return SEMVER.test(version) ? version : { without: 'silent' };
    },
    selfTest: (script) => {
      const file = path.join(rootReal, ...script.split('/'));
      const options = { cwd: tmpdir(), env };
      return (
        run((timeoutMs) => runNodeTool(file, ['--self-test'], { ...options, timeoutMs }))?.status ?? null
      );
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

const ONLY_UNTRUSTED =
  'on PATH is in this repository or a node_modules, or in a folder PATH does not name in full';

/** INS-01: the Node.js on PATH, which runs the hooks. */
export function nodeFindings(version: string | NoVersion): DoctorFinding[] {
  const why =
    'Claude Code starts each kit hook with the node on PATH, and goes on without a hook that fails.';
  const fix = 'install a supported LTS release from https://nodejs.org, and check node --version here.';
  if (typeof version !== 'string') {
    const [severity, problem] = {
      none: ['error', 'there is no node on PATH, so no kit hook runs, the guards included.'],
      untrusted: ['warn', `the only node ${ONLY_UNTRUSTED}, so doctor did not start it.`],
      unasked: [
        'info',
        'the node on PATH is a version manager’s, which picks one by folder; it is not checked.',
      ],
      silent: ['info', 'the node on PATH gave no version, so it is not checked.'],
    }[version.without] as [DoctorFinding['severity'], string];
    return machine('INS-01', severity, { problem, why, fix });
  }
  const [problem] = nodeVersionProblem(version)?.split('\n') ?? [];
  return problem === undefined ? [] : machine('INS-01', 'error', { problem, why, fix });
}

/** INS-02: the Claude Code version, where `claude` is on PATH. */
export function claudeFindings(version: string | NoVersion): DoctorFinding[] {
  const fix = 'run claude update.';
  if (typeof version !== 'string') {
    const found = {
      none: 'doctor found no claude on PATH',
      untrusted: `the only claude ${ONLY_UNTRUSTED}`,
      unasked: 'the claude on PATH is a .cmd script, which doctor does not start',
      silent: 'the claude on PATH gave no version',
    }[version.without];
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
