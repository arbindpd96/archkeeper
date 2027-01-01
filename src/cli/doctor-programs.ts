import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { DoctorFinding } from '../core/doctor/finding.js';
import { compareVersions, SEMVER } from '../core/version.js';
import { trustedPath } from '../hooks/runtime/git.js';
import { realOrUndefined } from '../hooks/runtime/project.js';
import { findProgram, runNodeTool, runProgram, type ToolRun } from '../hooks/runtime/tools.js';
import { outerRepository } from './doctor-repository.js';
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
/** The first Claude Code whose documentation has `onFailure` on a hook, which the strict preset rests on (ADR-0023). */
const STRICT_CLAUDE = '2.1.295';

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

/** A program doctor starts may start others by name, such as `env node` or git, so it gets the PATH git gets. */
function envWith(folders: string): NodeJS.ProcessEnv {
  const kept = Object.entries(process.env).filter(([name]) => !/^path$/i.test(name));
  return { ...Object.fromEntries(kept), PATH: folders };
}

/** Neither an update nor telemetry may come of asking Claude Code its version (ADR-0018). */
const QUIET = { DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' };

/**
 * A version manager's `node` is a script, or a link to the manager, that picks a Node.js by folder: in the project's a
 * file of the project may name the program it runs, and in any other folder it answers for another Node.js. One that
 * cannot be read may be such a script too.
 */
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
 * The real programs for a project: found only on PATH, in no `node_modules` and in no repository around it,
 * started outside the project through the hooks' runner with a PATH of such folders only, with 5 seconds each and
 * `budgetMs` in all from the first. A version manager's `node` is not started.
 */
export function programsFor(rootReal: string, budgetMs = BUDGET_MS): Programs {
  const repository = outerRepository(rootReal) ?? rootReal;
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

const WITHOUT: Record<NoVersion['without'], string> = {
  none: 'is not on PATH',
  untrusted:
    'is on PATH only in a repository around the project, a node_modules or a relative folder, so doctor did not start it',
  unasked: 'on PATH is a script or a link to another program, so doctor did not start it',
  silent: 'on PATH gave no version',
};

const NODE_RUNS = 'Claude Code starts each kit hook with the node on PATH';
const NODE_WHY = `${NODE_RUNS}, and goes on without a hook that fails.`;
const STRICT_NODE_WHY = `${NODE_RUNS}. This project uses the strict permission preset, so without it Claude Code 2.1.295 or later refuses every shell command and every edit.`;

/** INS-01: the Node.js on PATH, which runs the hooks; `strict` says that the strict preset is on. */
export function nodeFindings(version: string | NoVersion, strict = false): DoctorFinding[] {
  const why = strict ? STRICT_NODE_WHY : NODE_WHY;
  const install = 'install a supported LTS release from https://nodejs.org.';
  if (typeof version !== 'string') {
    const { without } = version;
    const fix =
      without === 'unasked' ? `run node --version in the project; if it is too old, ${install}` : install;
    const severity = without === 'none' ? 'error' : without === 'untrusted' ? 'warn' : 'info';
    return machine('INS-01', severity, { problem: `node ${WITHOUT[without]}.`, why, fix });
  }
  const [problem] = nodeVersionProblem(version)?.split('\n') ?? [];
  return problem === undefined ? [] : machine('INS-01', 'error', { problem, why, fix: install });
}

const STRICT_NEEDS = `the strict permission preset needs ${STRICT_CLAUDE} or later.`;

const andStrict = (strict: boolean): string => (strict ? `, and ${STRICT_NEEDS}` : '.');

function strictFindings(version: string): DoctorFinding[] {
  if (compareVersions(version, STRICT_CLAUDE) >= 0) return [];
  return machine('INS-02', 'warn', {
    problem: `this is Claude Code ${version}, but ${STRICT_NEEDS}`,
    why: 'an older one may let a call through when a guard cannot run.',
    fix: 'run claude update.',
  });
}

/** INS-02: the Claude Code version, where `claude` is on PATH; `strict` says that the strict preset is on. */
export function claudeFindings(version: string | NoVersion, strict = false): DoctorFinding[] {
  if (typeof version !== 'string') {
    const problem = `claude ${WITHOUT[version.without]}; its version is not checked.`;
    const why = strict ? STRICT_NEEDS : `the kit needs ${OLDEST_CLAUDE} or later.`;
    return machine('INS-02', 'info', { problem, why, fix: 'run claude --version yourself.' });
  }
  const isTooOld = compareVersions(version, OLDEST_CLAUDE) < 0;
  if (strict && !isTooOld) return strictFindings(version);
  if (compareVersions(version, CURRENT_CLAUDE) >= 0) return [];
  const wanted = isTooOld ? `needs ${OLDEST_CLAUDE}` : `is made for ${CURRENT_CLAUDE}`;
  return machine('INS-02', isTooOld ? 'error' : 'warn', {
    problem: `this is Claude Code ${version}, but the kit ${wanted} or later${andStrict(strict)}`,
    why: isTooOld ? 'it never reads AGENTS.md by itself.' : 'settings and hooks may work otherwise there.',
    fix: 'run claude update.',
  });
}
