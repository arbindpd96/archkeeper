import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BRAND } from '../core/brand.js';
import { WORDS } from '../core/command-words.js';
import type { DoctorFinding } from '../core/doctor/finding.js';
import type { SelfTest } from '../core/doctor/install.js';
import { compareVersions, SEMVER } from '../core/version.js';
import { gitRunner, startsGit, trustedPath } from '../system/git.js';
import { realOrUndefined } from '../system/project.js';
import { findProgram, runNodeTool, runProgram, type ToolRun } from '../system/tools.js';
import { outerRepository } from './outer-repository.js';
import { nodeVersionProblem } from './node-version.js';
import { readFileBytes } from './project-files.js';

const TIMEOUT_MS = 5_000;
/** What all the programs doctor starts, but git, may take together. */
const BUDGET_MS = 10_000;
/** From here on a self-test that starts git is not run: some start it ten times, so it could not end in time. */
const SLOW_GIT_MS = 1_000;
/** From here on git is named as the reason when a self-test that starts it did not end in time. */
const HELD_UP_MS = 250;
/** What one start of Claude Code may take, the user's own hooks included. */
const LIVE_MS = 30_000;
/** Far more than a version manager's script holds, and far less than a Node.js. */
const SHIM_BYTES = 1_000_000;
/** The first Claude Code that reads AGENTS.md by itself, and the one the kit is made for (reference §11). */
const OLDEST_CLAUDE = '2.1.277';
const CURRENT_CLAUDE = '2.1.283';
/** The first Claude Code whose documentation has `onFailure` on a hook, which the strict preset rests on (ADR-0023). */
const STRICT_CLAUDE = '2.1.295';

/** Why doctor has no version of a program; {@link WITHOUT} says what each word means. */
export interface NoVersion {
  readonly without: 'none' | 'untrusted' | 'unasked' | 'silent';
}

/** The programs doctor starts besides git, injected so that no test starts the real `claude`. */
export interface Programs {
  readonly version: (name: 'node' | 'claude') => string | NoVersion;
  readonly selfTest: SelfTest;
  /**
   * How to start Claude Code in a folder so that it runs the hooks of a start, writes `log` and asks no model.
   * It gives the exit code, or null when Claude Code did not end in time.
   */
  readonly starter: () => NoVersion | ((folder: string, log: string) => number | null);
}

/** A program doctor starts may start others by name, such as `env node` or git, so it gets the PATH git gets. */
function envWith(folders: string): NodeJS.ProcessEnv {
  const kept = Object.entries(process.env).filter(([name]) => !/^path$/i.test(name));
  return { ...Object.fromEntries(kept), PATH: folders };
}

/** Neither an update nor telemetry may come of asking Claude Code its version (ADR-0018). */
const QUIET = { DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' };

// A version manager's `node` is a script, or a link to the manager, that picks a Node.js by folder.
// In the project, a file of the project could choose the program. Elsewhere it answers for another Node.js.
function isShim(real: string): boolean {
  if (!/^node(?:js)?-?[\d.]*(?:\.exe)?$/i.test(path.basename(real))) return true;
  try {
    return readFileBytes(real, SHIM_BYTES)?.toString('latin1', 0, 2) === '#!';
  } catch {
    // One that cannot be read may be such a script too.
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
 * How long git takes only to start, in milliseconds. The first start after a boot can be slow once, so a second one counts.
 * Both share one deadline: a second start that was cut off there says nothing, and the first one counts.
 */
function startOfGit(rootReal: string): number {
  const git = gitRunner(rootReal, TIMEOUT_MS);
  const once = (): { ms: number; isCut: boolean } => {
    const start = performance.now();
    const isCut = git?.(['--version']).status === null;
    return { ms: performance.now() - start, isCut };
  };
  const first = once();
  if (first.ms <= SLOW_GIT_MS) return first.ms;
  const second = once();
  return second.isCut ? first.ms : Math.min(first.ms, second.ms);
}

/**
 * The real programs for a project, taken only from PATH folders outside its repositories and any `node_modules`.
 * They run outside the project and share `budgetMs`, which starts to count with the first one.
 */
export function programsFor(rootReal: string, budgetMs = BUDGET_MS, liveMs = LIVE_MS): Programs {
  const repository = outerRepository(rootReal) ?? rootReal;
  const folders = trustedPath(repository);
  const env = envWith(folders);
  let deadline: number | undefined;
  let gitMs: number | undefined;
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
      gitMs ??= startOfGit(rootReal);
      const slow = { gitMs: startsGit(readFileSync(file, 'utf8')) ? gitMs : 0 };
      if (slow.gitMs > SLOW_GIT_MS) return slow;
      const ran = run((timeoutMs) => runNodeTool(file, ['--self-test'], { ...options, timeoutMs }));
      const status = ran?.status ?? null;
      return status === null && slow.gitMs > HELD_UP_MS ? slow : status;
    },
    starter: () => {
      const program = findProgram('claude', repository, folders);
      if (program === undefined) return whyNone('claude', rootReal, folders);
      // With a prompt, whoever is signed in would pay for an answer. No MCP server of theirs is needed here.
      const quietly = ['--init-only', '--strict-mcp-config', '--debug-file'];
      return (folder, log) => {
        // Claude Code keeps a folder for each session among its temporary files, and leaves it there.
        const own = { ...env, ...QUIET, CLAUDE_CODE_TMPDIR: path.dirname(folder) };
        const options = { cwd: folder, env: own, timeoutMs: liveMs };
        return runProgram(program, [...quietly, log], options).status;
      };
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

/** Each word of {@link NoVersion} as the end of a sentence about the program. */
export const WITHOUT: Record<NoVersion['without'], string> = {
  none: 'is not on PATH',
  untrusted: `is on PATH only in a repository around the project, a node_modules or a relative folder, so ${WORDS.check} did not start it`,
  unasked: `on PATH is a script or a link to another program, so ${WORDS.check} did not start it`,
  silent: 'on PATH gave no version',
};

const NODE_RUNS = 'Claude Code starts each of our hooks with the node on PATH';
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
    const why = strict ? STRICT_NEEDS : `${BRAND.displayName} needs ${OLDEST_CLAUDE} or later.`;
    return machine('INS-02', 'info', { problem, why, fix: 'run claude --version yourself.' });
  }
  const isTooOld = compareVersions(version, OLDEST_CLAUDE) < 0;
  if (strict && !isTooOld) return strictFindings(version);
  if (compareVersions(version, CURRENT_CLAUDE) >= 0) return [];
  const wanted = isTooOld ? `needs ${OLDEST_CLAUDE}` : `is made for ${CURRENT_CLAUDE}`;
  return machine('INS-02', isTooOld ? 'error' : 'warn', {
    problem: `this is Claude Code ${version}, but ${BRAND.displayName} ${wanted} or later${andStrict(strict)}`,
    why: isTooOld ? 'it never reads AGENTS.md by itself.' : 'settings and hooks may work otherwise there.',
    fix: 'run claude update.',
  });
}
