import { spawn, spawnSync } from 'node:child_process';
import { constants } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The file and flag that start the supervisor: the hook's own bundle once built, or this file while vitest runs it.
 * Node.js then loads this file as it is, so it may import only node: built-ins.
 */
export const SUPERVISOR = [fileURLToPath(import.meta.url), '--supervise'] as const;
const WINDOWS = process.platform === 'win32';
// What a run printed last: far more than the lines Claude gets, so a secret's first lines are seen before they are cut.
const KEPT = 200_000;
/** The most bytes a supervised run answers with: its kept output as JSON, every character escaped. */
export const MAX_ANSWER = 8 * KEPT;
// How long output may still arrive once the command has exited; whatever then holds its pipes was left behind.
const DRAIN_MS = 1000;
const WATCH_MS = 500;

/** How a supervised run ended: its exit status, or why it has none, and the last of what it printed. */
export interface SupervisedRun {
  /** The exit code, or 128 plus the number of the signal that ended it; null when it ran out of time or never ran. */
  readonly status: number | null;
  readonly timedOut: boolean;
  readonly output: string;
}

/** The answer for a command that could not start, or whose supervisor could not. */
export const NEVER_RAN: SupervisedRun = { status: null, timedOut: false, output: '' };

function killQuietly(pid: number): void {
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // It has already ended, which is what the kill was for.
  }
}

// ps by its fixed path, never from a PATH the project may lead; without it only the process group is killed.
function descendants(root: number): number[] {
  const listed = spawnSync('/bin/ps', '-A -o pid=,ppid='.split(' '), { encoding: 'utf8', timeout: 2000 });
  const pairs = (listed.status === 0 ? listed.stdout : '')
    .split('\n')
    .map((line) => line.trim().split(/\s+/).map(Number));
  const found = [root];
  for (const parent of found) {
    found.push(...pairs.flatMap(([pid = 0, ppid]) => (ppid === parent && !found.includes(pid) ? [pid] : [])));
  }
  return found.slice(1);
}

// The command leads a process group of its own on POSIX. One of its processes may lead another, as a browser does that a
// test starts. So while the command lives, its descendants and their groups are killed too.
function killTree(root: number, alive: boolean): void {
  if (WINDOWS) {
    const taskkill = path.join(process.env.SystemRoot ?? String.raw`C:\Windows`, 'System32', 'taskkill.exe');
    if (alive) {
      spawnSync(taskkill, `/PID ${String(root)} /T /F`.split(' '), { windowsHide: true, timeout: 5000 });
    }
    return;
  }
  for (const pid of [root, ...(alive ? descendants(root) : [])]) {
    killQuietly(-pid);
    if (alive) killQuietly(pid);
  }
}

function supervise(parent: number, timeoutMs: number, command: readonly string[]): void {
  const [file = '', ...args] = command;
  const child = spawn(file, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: !WINDOWS,
    windowsHide: true,
  });
  let output = '';
  let exited: number | undefined;
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8').on('data', (text: string) => {
      output = (output + text).slice(-KEPT);
    });
  }
  let ended = false;
  const end = (run?: SupervisedRun): void => {
    if (ended) return;
    ended = true;
    if (child.pid !== undefined) killTree(child.pid, exited === undefined);
    if (run === undefined) process.exit(1);
    process.stdout.write(JSON.stringify(run), () => process.exit(0));
  };
  const finish = (): void => {
    end({ status: exited ?? null, timedOut: exited === undefined, output });
  };
  child.on('error', () => {
    end(NEVER_RAN);
  });
  child.on('exit', (code, signal) => {
    exited = code ?? 128 + (signal === null ? 0 : constants.signals[signal]);
    setTimeout(finish, DRAIN_MS);
  });
  child.on('close', finish);
  setTimeout(finish, timeoutMs);
  // Claude Code ends a hook the user interrupts, and nothing then waits for this run, so it ends as well.
  setInterval(() => {
    try {
      process.kill(parent, 0);
      if (process.ppid === parent) return;
    } catch {
      // The hook is gone, so the run ends below.
    }
    end();
  }, WATCH_MS);
}

if (process.argv[2] === SUPERVISOR[1]) {
  const [parent, timeoutMs, ...command] = process.argv.slice(3);
  supervise(Number(parent), Number(timeoutMs), command);
}
