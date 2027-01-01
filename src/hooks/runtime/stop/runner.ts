import path from 'node:path';
import { type CommandLookup, isRegularFile, programTool } from '../project-tools.js';
import { realOrUndefined } from '../../../system/project.js';
import { findProgram, runNodeTool } from '../../../system/tools.js';
import { NPM } from './agreement.js';
import { MAX_ANSWER, NEVER_RAN, type SupervisedRun, SUPERVISOR } from './supervise.js';

const NPM_CLI = 'node_modules/npm/bin/npm-cli.js';

// Node.js installs npm beside itself, in node_modules on Windows and in ../lib/node_modules elsewhere; Homebrew links
// npm on PATH to its own, which counts only as npm's own entry. Without npm on PATH, '' adds no candidate.
function npmCli(projectDir: string): string | undefined {
  const folder = path.dirname(process.execPath);
  const linked = realOrUndefined(findProgram('npm', projectDir) ?? '') ?? '';
  return [
    path.join(folder, NPM_CLI),
    path.join(folder, '../lib', NPM_CLI),
    linked.endsWith(`/${NPM_CLI}`) ? linked : '',
  ].find(isRegularFile);
}

// npm runs only the script it is asked for: no pre- or post-script (ADR-0015), and no check of the registry for a
// newer npm, which it otherwise makes once a week (ADR-0018).
function npmCommand(projectDir: string, args: readonly string[]): CommandLookup {
  const [command, ...rest] = args;
  const options = rest.slice(0, rest.includes('--') ? rest.indexOf('--') : rest.length);
  const script = command === 'test' || (command === 'run' && !(rest[0] ?? '-').startsWith('-'));
  if (!script || options.some((arg) => arg.startsWith('-'))) {
    return { refused: 'npm runs only as npm test or npm run <script>, its options after --' };
  }
  const entry = npmCli(projectDir);
  if (entry === undefined) return { missing: 'npm beside Node.js or on PATH' };
  return { tool: { entry }, args: ['--ignore-scripts', '--no-update-notifier'].concat(args) };
}

/**
 * The program `checks.stop` names and its arguments, run with no shell (ADR-0015, #38): npm only as `npm test` or
 * `npm run <script>`, through npm's own JS entry with `--ignore-scripts` before the rest; else a JS bin from
 * node_modules or a program from `.venv` or PATH, never a shell, wrapper, package or task runner. npm install,
 * exec and ci are refused with every other npm command.
 */
export function stopCommand(projectDir: string, argv: readonly string[]): CommandLookup {
  const [first = '', ...rest] = argv;
  if (NPM.test(first)) return npmCommand(projectDir, rest);
  const found = programTool(projectDir, first);
  return 'tool' in found ? { tool: found.tool, args: rest } : found;
}

/**
 * Runs a program by its absolute path with an argument array and no shell, under a supervisor process that outlives
 * this hook just long enough to end the run: at the deadline, once the command has exited, or when the hook itself is
 * killed, it kills what the command started, so no test process stays behind (ADR-0015).
 */
export function runSupervised(command: readonly string[], cwd: string, timeoutMs: number): SupervisedRun {
  const [supervisor, flag] = SUPERVISOR;
  const watched = [flag, String(process.pid), String(timeoutMs), ...command];
  // The supervisor keeps the time itself and then cleans up, so its own deadline only covers one that hangs.
  const options = { cwd, timeoutMs: timeoutMs + 8000, maxBuffer: MAX_ANSWER, detached: true };
  try {
    return JSON.parse(runNodeTool(supervisor, watched, options).stdout) as SupervisedRun;
  } catch {
    return NEVER_RAN;
  }
}
