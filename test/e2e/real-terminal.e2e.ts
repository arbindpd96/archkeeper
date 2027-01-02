import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BRAND } from '../../src/core/brand.js';
import { REPO_ROOT } from '../helpers.js';
import { type InstalledKit, Runner } from './kit.js';
import { checkOffline, Project } from './project.js';
import { changesBetween, snapshot } from './user-edits.js';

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

/** The text to wait for, and the keys to type then. */
type Step = readonly [text: string, keys: string];

/** What the driver saw: how the program ended, whether it went quiet, and all it printed without its colours. */
interface Seen {
  readonly code: number | null;
  readonly stalled: boolean;
  readonly unanswered: readonly string[];
  readonly colour: boolean;
  readonly text: string;
}

const hasTerminal =
  process.platform !== 'win32' &&
  spawnSync('python3', ['-c', 'import pty'], { stdio: 'ignore' }).status === 0;

describe.skipIf(!hasTerminal)('in a real terminal (skipped on Windows and without python3)', () => {
  const work = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'kit terminal é ')));
  const runner = new Runner(work);
  let kit: InstalledKit;

  beforeAll(async () => {
    kit = await runner.install((await runner.pack(REPO_ROOT)).tarball, 'kit');
  });

  afterAll(() => {
    rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  });

  async function typed(project: Project, words: readonly string[], steps: readonly Step[], slow = false) {
    const plan = JSON.stringify({ steps, slow });
    const ran = await project.python(kit, TERMINAL, [plan, process.execPath, kit.bin, ...words], SCREEN);
    expect(ran.code, ran.stderr).toBe(0);
    const seen = JSON.parse(ran.stdout) as Seen;
    expect(seen, seen.text).toMatchObject({ stalled: false, unanswered: [], colour: true });
    checkOffline(project);
    return seen;
  }

  it.each([
    ['at once', false],
    ...Array.from({ length: SLOW_RUNS }, (_, run) => [`slowly, run ${String(run + 1)}`, true] as const),
  ] as const)('setup writes its files after two Enters, read %s', async (name, slow) => {
    const project = new Project(runner, name, 'ts-app');
    const { code, text } = await typed(project, ['setup'], [SIZE, [PLAN, ENTER]], slow);
    expect(code, text).toBe(0);
    expect(text).toContain('files in place.');
    expect(text.trimEnd()).toMatch(/setup --help\.$/);
    for (const file of ['CLAUDE.md', 'AGENTS.md', '.claude/settings.json', `${BRAND.stateDir}/lock.json`]) {
      expect(existsSync(path.join(project.dir, file)), file).toBe(true);
    }
  });

  it('setup writes nothing after a No to the plan', async () => {
    const project = new Project(runner, 'no', 'ts-app');
    const before = snapshot(project.dir);
    const steps: Step[] = [SIZE, [PLAN, DOWN], ['Enter takes: No', ENTER]];
    const { code, text } = await typed(project, ['setup'], steps);
    expect(code, text).toBe(1);
    expect(text).toContain('Stopped. Nothing was written.');
    expect(changesBetween(before, snapshot(project.dir))).toEqual({ added: [], changed: [], removed: [] });
  });

  it('the start screen takes an arrow and Enter, and looks without writing', async () => {
    const project = new Project(runner, 'start', 'ts-app');
    const before = snapshot(project.dir);
    const steps: Step[] = [
      ['Enter takes: Set up this project', DOWN],
      ['Enter takes: Look first', ENTER],
    ];
    const { code, text } = await typed(project, [], steps);
    expect(code, text).toBe(0);
    expect(text).toContain('You only looked. Nothing was written.');
    expect(changesBetween(before, snapshot(project.dir))).toEqual({ added: [], changed: [], removed: [] });
  });
});
