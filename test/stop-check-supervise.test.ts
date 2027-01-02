import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { runSupervised } from '../src/hooks/runtime/stop/runner.js';
import { agreeTo } from './hook-helpers.js';
import { BRAND } from '../src/core/brand.js';
import { REPO_ROOT, realTemp, tempRepo, withEnv, writeFiles } from './helpers.js';
import { timeLimit } from './time-limit.js';

const onWindows = process.platform === 'win32';
// Each stand-in ends by itself after 20 seconds, so a failed test leaves nothing behind for long.
// They work in the system temp folder, since Windows cannot delete a folder a live process works in.
const STAY = `const fs = require('node:fs');
fs.writeFileSync(process.argv[2], String(process.pid));
setTimeout(() => {}, 20000);
`;
const HANGS = `const { spawn } = require('node:child_process');
const [dir, detached, stdio, ends] = process.argv.slice(2);
spawn(process.execPath, [dir + '/stay.js', dir + '/child.pid'], { cwd: require('node:os').tmpdir(), stdio, detached: detached === 'yes' }).unref();
const timer = setInterval(() => {
  if (!require('node:fs').existsSync(dir + '/child.pid')) return;
  console.log('started');
  clearInterval(timer);
  if (ends === 'hangs') setTimeout(() => {}, 20000);
}, 20);
`;

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function endsSoon(pid: number): Promise<boolean> {
  for (let tries = 0; tries < 50; tries += 1) {
    if (!isAlive(pid)) return true;
    await wait(100);
  }
  return false;
}

const childOf = (dir: string): number => Number(readFileSync(path.join(dir, 'child.pid'), 'utf8'));
const command = (dir: string, ...args: string[]): string[] => [
  process.execPath,
  path.join(dir, 'hangs.js'),
  dir,
  ...args,
];
const stand = (): string => realTemp({ 'stay.js': STAY, 'hangs.js': HANGS });

describe('a supervised test run leaves no process behind (HOOK-1)', () => {
  it('kills a hanging run and the process it started at the time limit', async () => {
    const dir = stand();
    const run = runSupervised(command(dir, 'no', 'ignore', 'hangs'), dir, 3000);
    expect(run).toEqual({ status: null, timedOut: true, output: 'started\n' });
    expect(await endsSoon(childOf(dir))).toBe(true);
  });

  // The sandbox some developers run tests in refuses ps, which finds a process that leads a group of its own.
  it.skipIf(process.platform === 'darwin' && process.env.CI === undefined)(
    'kills a process in a group of its own too, such as a browser a test drives',
    async () => {
      const dir = stand();
      expect(runSupervised(command(dir, 'yes', 'ignore', 'hangs'), dir, 3000).timedOut).toBe(true);
      expect(await endsSoon(childOf(dir))).toBe(true);
    },
  );

  it.skipIf(onWindows)(
    'kills a server the tests left in the background, and does not wait for it',
    async () => {
      const dir = stand();
      const started = Date.now();
      const run = runSupervised(command(dir, 'no', 'inherit', 'ends'), dir, 15_000);
      expect(run).toEqual({ status: 0, timedOut: false, output: 'started\n' });
      // Below the 15 seconds after which the run would end anyway.
      expect(Date.now() - started).toBeLessThan(timeLimit(10_000, 14_000));
      expect(await endsSoon(childOf(dir))).toBe(true);
    },
  );

  it('says that a program that cannot start never ran', () => {
    const dir = realTemp();
    const run = runSupervised([path.join(dir, 'missing')], dir, 3000);
    expect(run).toEqual({ status: null, timedOut: false, output: '' });
  });
});

describe('the built hook, killed while its tests run (HOOK-1)', () => {
  it('ends the tests and what they started, as when the user interrupts Claude', async () => {
    const dir = tempRepo({ '.gitignore': 'node_modules/\n', 'a.js': '1;\n' });
    const holder = stand();
    writeFiles(dir, {
      [`${BRAND.stateDir}/config.json`]: JSON.stringify({
        options: { 'stop-check': { 'checks.stop': ['checker', holder, 'no', 'ignore', 'hangs'] } },
      }),
      [`${BRAND.stateDir}/lock.json`]: JSON.stringify({ modules: ['stop-check'] }),
      'node_modules/checker/package.json': JSON.stringify({ name: 'checker', bin: './check.js' }),
      'node_modules/checker/check.js': HANGS,
      'a.js': '2;\n',
    });
    agreeTo(dir, ['checker', holder, 'no', 'ignore', 'hangs']);
    const hook = spawn(process.execPath, [path.join(REPO_ROOT, 'dist/hooks/turn-checks.mjs')], {
      cwd: dir,
      stdio: ['pipe', 'ignore', 'ignore'],
      env: withEnv({ CLAUDE_PROJECT_DIR: dir }),
    });
    hook.stdin.end('{"hook_event_name":"Stop","stop_hook_active":false}');
    for (let tries = 0; tries < 100 && !existsSync(path.join(holder, 'child.pid')); tries += 1) {
      await wait(100);
    }
    const child = childOf(holder);
    expect(isAlive(child)).toBe(true);
    hook.kill('SIGKILL');
    expect(await endsSoon(child)).toBe(true);
  });
});
