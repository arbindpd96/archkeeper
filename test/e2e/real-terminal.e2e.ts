import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { BRAND } from '../../src/core/brand.js';
import { REPO_ROOT } from '../helpers.js';
import { type InstalledKit, Runner } from './kit.js';
import { checkOffline, Project } from './project.js';
import { checkScreen, type Driven, type Plan, type Seen, seenIn, wantedScreen } from './terminal-run.js';
import { changesBetween, snapshot } from './user-edits.js';
import { commandLine } from './windows-terminal.js';

const TERMINAL = path.join(import.meta.dirname, 'fixtures/real-terminal.py');
/** How often setup runs while its output is read as a slow terminal does, a few hundred bytes and then a pause. */
const SLOW_RUNS = Number(process.env.KIT_E2E_SLOW_RUNS ?? 5);
/** A terminal with colours outside CI, whatever the tests themselves run in. */
const SCREEN: NodeJS.ProcessEnv = {
  TERM: 'xterm-256color',
  CI: undefined,
  NO_COLOR: undefined,
  FORCE_COLOR: undefined,
  COLORTERM: undefined,
  TERM_PROGRAM: undefined,
  TMUX: undefined,
};
const ENDLESS = "console.log('pid:' + process.pid); setInterval(() => process.stdout.write('.'), 20);";

const onWindows = process.platform === 'win32';
const hasTerminal = onWindows || spawnSync('python3', ['-c', 'import pty'], { stdio: 'ignore' }).status === 0;
/** How many bits Node.js gives a colour there; with 24 an edge between two shades is half a block. */
const DEPTH = onWindows ? 24 : 8;

function isRunning(pid: number): boolean {
  try {
    return process.kill(pid, 0);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** A run of the kit: the words after its name, the answers to pick by their values, and how the output is read. */
interface Run {
  readonly name: string;
  readonly command?: string;
  readonly picks: readonly string[];
  readonly code: number;
  readonly slow?: boolean;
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

  /**
   * Runs the kit for a person, and its source in a second copy of the project, which says what to type and to see.
   * The copies may differ in their path alone: a page that shows a time or a path in full would differ each time.
   */
  async function checkRun({ name, command, picks, code, slow = false }: Run): Promise<Project> {
    const twin = new Project(runner, `${name}, twin`, 'ts-app');
    const wanted = await wantedScreen(twin.dir, command, picks, { depth: DEPTH });
    const project = new Project(runner, name, 'ts-app');
    const words = command === undefined ? [] : [command];
    const seen = await driven(project, [kit.bin, ...words], { steps: wanted.steps, slow });
    const ended = { code, stalled: false, endless: false, unanswered: [], colour: true };
    expect(seen, seen.text).toMatchObject(ended);
    checkScreen(seen, wanted);
    checkOffline(project);
    return project;
  }

  async function checkNothingWritten(run: Run): Promise<void> {
    const { dir } = await checkRun(run);
    const before = snapshot(new Project(runner, `${run.name}, untouched`, 'ts-app').dir);
    expect(changesBetween(before, snapshot(dir))).toEqual({ added: [], changed: [], removed: [] });
  }

  it.each([
    ['at once', false],
    ...Array.from({ length: SLOW_RUNS }, (_, run) => [`slowly, run ${String(run + 1)}`, true] as const),
  ] as const)('setup writes its files after two Enters, read %s', async (name, slow) => {
    const picks = ['medium', 'yes'];
    const { dir } = await checkRun({ name, command: 'setup', picks, code: 0, slow });
    for (const file of ['CLAUDE.md', 'AGENTS.md', '.claude/settings.json', `${BRAND.stateDir}/lock.json`]) {
      expect(existsSync(path.join(dir, file)), file).toBe(true);
    }
  });

  it('setup writes nothing after a No to the plan', async () => {
    await checkNothingWritten({ name: 'no', command: 'setup', picks: ['medium', 'no'], code: 1 });
  });

  it('the start screen takes an arrow and Enter, and looks without writing', async () => {
    await checkNothingWritten({ name: 'start', picks: ['look'], code: 0 });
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
