import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { BRAND } from '../../src/core/brand.js';
import { REPO_ROOT } from '../helpers.js';
import { type InstalledKit, Runner } from './kit.js';
import { checkOffline, Project } from './project.js';
import {
  checkScreen,
  type Driven,
  type Plan,
  type Seen,
  seenIn,
  type Step,
  wantedScreen,
} from './terminal-run.js';
import { changesBetween, snapshot } from './user-edits.js';
import { commandLine } from './windows-terminal.js';

const TERMINAL = path.join(import.meta.dirname, 'fixtures/real-terminal.py');
const ENTER = '\r';
const DOWN = '\u001b[B';
const SIZE: Step = ['Enter takes: medium', ENTER];
const PLAN = 'Show every file';
/** How often setup runs while its output is read as a slow terminal does, a few hundred bytes and then a pause. */
const SLOW_RUNS = Number(process.env.KIT_E2E_SLOW_RUNS ?? 5);
/** A terminal with colours outside CI, whatever the tests themselves run in. */
const SCREEN: NodeJS.ProcessEnv = {
  TERM: 'xterm-256color',
  CI: undefined,
  NO_COLOR: undefined,
  FORCE_COLOR: undefined,
  COLORTERM: undefined,
};
const ENDLESS = "console.log('pid:' + process.pid); setInterval(() => process.stdout.write('.'), 20);";

const onWindows = process.platform === 'win32';
const hasTerminal = onWindows || spawnSync('python3', ['-c', 'import pty'], { stdio: 'ignore' }).status === 0;

function isRunning(pid: number): boolean {
  try {
    return process.kill(pid, 0);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

describe.skipIf(!hasTerminal)('in a real terminal (skipped without python3 on Linux and macOS)', () => {
  const work = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'kit terminal é ')));
  const runner = new Runner(work);
  let kit: InstalledKit;

  beforeAll(async () => {
    kit = await runner.install((await runner.pack(REPO_ROOT)).tarball, 'kit');
  });

  afterAll(() => {
    rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  });

  /** Runs a program in the system's own pseudo-terminal: both drivers take the same plan and report the same. */
  async function driven(project: Project, words: readonly string[], plan: Plan): Promise<Seen> {
    const command = [process.execPath, ...words];
    if (onWindows) return seenIn(await project.inConsole(kit, commandLine(command), plan, SCREEN));
    const ran = await project.python(kit, TERMINAL, [JSON.stringify(plan), ...command], SCREEN);
    expect(ran.code, ran.stderr).toBe(0);
    return seenIn(JSON.parse(ran.stdout) as Driven);
  }

  async function typed(project: Project, words: readonly string[], steps: readonly Step[], slow = false) {
    const seen = await driven(project, [kit.bin, ...words], { steps, slow });
    const wanted = { stalled: false, endless: false, unanswered: [], colour: true };
    expect(seen, seen.text).toMatchObject(wanted);
    checkOffline(project);
    return seen;
  }

  /** A second copy of a project, in which the kit's source says what must stand on the screen. */
  const twin = (name: string): string => new Project(runner, `${name}, twin`, 'ts-app').dir;

  it.each([
    ['at once', false],
    ...Array.from({ length: SLOW_RUNS }, (_, run) => [`slowly, run ${String(run + 1)}`, true] as const),
  ] as const)('setup writes its files after two Enters, read %s', async (name, slow) => {
    const project = new Project(runner, name, 'ts-app');
    const seen = await typed(project, ['setup'], [SIZE, [PLAN, ENTER]], slow);
    expect(seen.code, seen.text).toBe(0);
    checkScreen(seen, await wantedScreen(twin(name), 'setup', ['medium', true]));
    for (const file of ['CLAUDE.md', 'AGENTS.md', '.claude/settings.json', `${BRAND.stateDir}/lock.json`]) {
      expect(existsSync(path.join(project.dir, file)), file).toBe(true);
    }
  });

  it('setup writes nothing after a No to the plan', async () => {
    const project = new Project(runner, 'no', 'ts-app');
    const before = snapshot(project.dir);
    const steps: Step[] = [SIZE, [PLAN, DOWN], ['Enter takes: No', ENTER]];
    const seen = await typed(project, ['setup'], steps);
    expect(seen.code, seen.text).toBe(1);
    checkScreen(seen, await wantedScreen(twin('no'), 'setup', ['medium', false]));
    expect(seen.text).toContain('Stopped. Nothing was written.');
    expect(changesBetween(before, snapshot(project.dir))).toEqual({ added: [], changed: [], removed: [] });
  });

  it('the start screen takes an arrow and Enter, and looks without writing', async () => {
    const project = new Project(runner, 'start', 'ts-app');
    const before = snapshot(project.dir);
    const steps: Step[] = [
      ['Enter takes: Set up this project', DOWN],
      ['Enter takes: Look first', ENTER],
    ];
    const seen = await typed(project, [], steps);
    expect(seen.code, seen.text).toBe(0);
    checkScreen(seen, await wantedScreen(twin('start'), undefined, ['look']));
    expect(seen.text).toContain('You only looked. Nothing was written.');
    expect(changesBetween(before, snapshot(project.dir))).toEqual({ added: [], changed: [], removed: [] });
  });

  it('a program that prints without end is stopped, and none of it is left', async () => {
    const project = new Project(runner, 'endless', 'ts-app');
    const seen = await driven(project, ['-e', ENDLESS], { steps: [], slow: false, limit: 10 });
    expect(seen).toMatchObject({ code: null, stalled: false, endless: true });
    const pid = Number(/pid:(\d+)/.exec(seen.text)?.[1]);
    expect(pid).toBeGreaterThan(0);
    await vi.waitUntil(() => !isRunning(pid), { timeout: 10_000, interval: 100 });
  });
});
