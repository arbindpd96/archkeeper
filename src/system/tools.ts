import { spawnSync } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { constants as osConstants } from 'node:os';
import path from 'node:path';
import { isInside, realOrUndefined } from './project.js';

/** An npm `.cmd` or `.bat` shim, which needs a shell on Windows (ADR-0015). */
export const SHIM = /\.(?:cmd|bat)$/i;

/**
 * What a program printed and how it ended.
 * One that could not start leaves `stdout` and `stderr` undefined, whatever the types say, so look at `status` first.
 */
export interface ToolRun {
  /**
   * The exit code, or 128 plus the signal's number when a signal ended the program on its own.
   * Null when it could not start, was killed at its deadline, or printed past `maxBuffer`, which cuts its output.
   */
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/** Where and how long a program runs, and how much it may print; a field left undefined takes its default. */
export interface ToolOptions {
  readonly cwd: string;
  /** How long it may run, in milliseconds: 10,000 by default, a literal since each hook bundle counts its bytes. */
  readonly timeoutMs?: number | undefined;
  /** Its environment; by default this process's with colour off (`FORCE_COLOR=0`, `NO_COLOR=1`), as a hook reads it. */
  readonly env?: NodeJS.ProcessEnv | undefined;
  /** The most bytes stdout or stderr may hold; past it the program is stopped and its status is null. 1 MiB by default. */
  readonly maxBuffer?: number | undefined;
  /** Whether it leads a process group of its own, so a signal to this process's group does not reach it. */
  readonly detached?: boolean;
}

function isProgram(file: string): boolean {
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

/**
 * Runs a program by its absolute path with an argument array, never through a shell (ADR-0015).
 * Throws for a relative path, or for an npm shim, which needs a shell on Windows.
 */
export function runProgram(file: string, args: readonly string[], options: ToolOptions): ToolRun {
  if (!path.isAbsolute(file) || SHIM.test(file)) {
    throw new Error(`${path.basename(file)} is not an absolute path to a real program`);
  }
  // Node.js takes `detached` here as spawn does, though its types leave it out of an object literal.
  const spawned = {
    cwd: options.cwd,
    detached: options.detached,
    encoding: 'utf8' as const,
    stdio: ['ignore' as const],
    timeout: options.timeoutMs ?? 10_000,
    // A program that ignores SIGTERM cannot hold the hook past its deadline, though it gets no chance to clean up.
    killSignal: 'SIGKILL' as const,
    windowsHide: true,
    env: options.env ?? { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' },
    maxBuffer: options.maxBuffer ?? 1_048_576,
  };
  const run = spawnSync(file, args, spawned);
  // spawnSync waits until the output pipes close, and a server that a test left running holds them up to the deadline.
  // The program itself has exited then, so its status counts. A signal without an error, as after a crash, ended the
  // program on its own and gets the status a shell gives it.
  const cut = (run.error as NodeJS.ErrnoException | undefined)?.code === 'ENOBUFS';
  return {
    status: cut ? null : !run.error && run.signal ? 128 + osConstants.signals[run.signal] : run.status,
    stdout: run.stdout,
    stderr: run.stderr,
  };
}

/** Runs a Node.js tool's JS entry file with the Node.js that runs this hook, never with npx (ADR-0015). */
export function runNodeTool(entry: string, args: readonly string[], options: ToolOptions): ToolRun {
  return runProgram(process.execPath, [entry, ...args], options);
}

/**
 * The absolute folders of a PATH value, with quotes taken off.
 * One in a `node_modules` is left out, since npm and npx put the `.bin` of every folder above the project on PATH.
 */
export function absoluteFolders(pathValue: string): string[] {
  return pathValue
    .split(path.delimiter)
    .map((entry) => entry.replace(/^"(.*)"$/, '$1'))
    .filter((entry) => path.isAbsolute(entry) && !/[\\/]node_modules([\\/]|$)/i.test(entry));
}

/**
 * Finds a program such as git in the absolute PATH folders outside the project, or undefined when there is none.
 * A plain start could run one the project ships. Windows looks in the working folder first, and on POSIX an empty or
 * relative PATH entry means that folder. On Windows only a real `.exe` counts.
 */
export function findProgram(
  name: string,
  projectDir: string,
  pathValue = process.env.PATH ?? '',
): string | undefined {
  const rootReal = realOrUndefined(projectDir) ?? projectDir;
  const file = process.platform === 'win32' ? `${name}.exe` : name;
  return absoluteFolders(pathValue)
    .map((folder) => path.join(folder, file))
    .find((candidate) => {
      const real = realOrUndefined(candidate);
      return real !== undefined && !isInside(rootReal, real) && isProgram(candidate);
    });
}
