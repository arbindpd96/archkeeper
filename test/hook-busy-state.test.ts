import { type ChildProcess, spawn } from 'node:child_process';
import * as fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import type { Answer } from '../src/hooks/runtime/io.js';
import { LEDGER, noteRuns, readLedger, type Run } from '../src/hooks/runtime/proof/ledger.js';
import { waitForNotes } from '../src/hooks/runtime/proof/noting.js';
import { removeState, writeState } from '../src/hooks/runtime/state.js';
import { stopCheck } from '../src/hooks/runtime/stop/stop-check.js';
import { REPO_ROOT, tempDir, tempRepo, writeFiles } from './helpers.js';
import { agreeTo, blockReason } from './hook-helpers.js';
import { LOCK, lockOf } from './hook-turn-helpers.js';

vi.mock('node:fs', async (original) => {
  const actual = await original<typeof fs>();
  return {
    ...actual,
    lstatSync: vi.fn(actual.lstatSync),
    openSync: vi.fn(actual.openSync),
    renameSync: vi.fn(actual.renameSync),
    rmSync: vi.fn(actual.rmSync),
  };
});

const actual = await vi.importActual<typeof fs>('node:fs');
const STEPS = ['lstatSync', 'openSync', 'renameSync', 'rmSync'] as const;
const LOCAL = `${BRAND.stateDir}/local`;
const WRITTEN = { written: true };
const run = (at: number): Run => ({
  ...{ at, session: 's1', kind: 'test', id: `run-${String(at)}` },
  ...{ alone: true, ok: true },
});
const localOf = (dir: string): string[] => fs.readdirSync(path.join(dir, LOCAL)).sort();

afterEach(() => {
  for (const step of STEPS) vi.mocked(fs[step]).mockImplementation(actual[step] as never);
});

/** Refuses this step on a path with this word in it, with each code once, as Windows does while another has the file. */
function refuse(step: 'openSync' | 'renameSync' | 'rmSync', word: string, codes: string[]): void {
  const real = actual[step] as (...args: unknown[]) => unknown;
  const refused = (...args: unknown[]): unknown => {
    const code = args.some((arg) => String(arg).includes(word)) ? codes.shift() : undefined;
    if (code !== undefined) throw Object.assign(new Error(`${code}: refused`), { code });
    return real(...args);
  };
  vi.mocked(fs[step]).mockImplementation(refused as never);
}

describe('state that another program has open for a moment', () => {
  it('keeps the note when the list cannot be replaced at once', () => {
    const dir = tempDir();
    noteRuns(dir, [run(1)]);
    refuse('renameSync', LEDGER, ['EPERM', 'EBUSY']);
    expect(noteRuns(dir, [run(2)])).toEqual(WRITTEN);
    expect(readLedger(dir)).toEqual({ runs: [run(1), run(2)] });
  });

  it.each([LEDGER, '.gitignore'])('keeps the earlier runs when %s cannot be read at once', (file) => {
    const dir = tempDir();
    noteRuns(dir, [run(1)]);
    refuse('openSync', file, ['EBUSY', 'EPERM']);
    expect(noteRuns(dir, [run(2)])).toEqual(WRITTEN);
    expect(readLedger(dir)).toEqual({ runs: [run(1), run(2)] });
  });

  it('removes a mark that cannot be removed at once', () => {
    const dir = tempDir();
    writeState(dir, 'noting/1', '');
    refuse('rmSync', 'noting', ['EBUSY']);
    expect(removeState(dir, 'noting/1')).toBe(true);
    expect(fs.existsSync(path.join(dir, LOCAL, 'noting/1'))).toBe(false);
  });

  it('tries no other old mark after one that stays', () => {
    const dir = tempDir();
    for (const name of ['1', '2']) {
      writeState(dir, `noting/${name}`, '');
      fs.utimesSync(path.join(dir, LOCAL, 'noting', name), 1, 1);
    }
    refuse(
      'rmSync',
      'noting',
      Array.from({ length: 7 }, () => 'EPERM'),
    );
    waitForNotes(dir);
    expect(fs.readdirSync(path.join(dir, LOCAL, 'noting'))).toEqual(['1', '2']);
  });

  it('leaves no temp file, and names the first error, when the file stays closed', () => {
    const dir = tempDir();
    writeState(dir, LEDGER, 'old');
    refuse(
      'renameSync',
      LEDGER,
      Array.from({ length: 7 }, () => 'EPERM'),
    );
    refuse('rmSync', LEDGER, ['EBUSY']);
    expect(writeState(dir, LEDGER, 'new')).toEqual({ written: false, problem: 'EPERM: refused' });
    expect(localOf(dir)).toEqual(['.gitignore', LEDGER]);
  });

  it('writes into a folder that another hook makes at the same moment', () => {
    const dir = tempDir();
    const folder = path.join(dir, LOCAL, 'noting');
    const look = actual.lstatSync as (...args: unknown[]) => unknown;
    vi.mocked(fs.lstatSync).mockImplementation(((...args: unknown[]) => {
      const seen = look(...args);
      if (args[0] === folder && seen === undefined) actual.mkdirSync(folder);
      return seen;
    }) as never);
    expect(writeState(dir, 'noting/1', '')).toEqual(WRITTEN);
  });
});

describe('a run of the stop check that cannot be added to the list', () => {
  /** What the stop check answers after its program ended with this code, where the list cannot be written. */
  function answerAfter(code: number): Answer {
    const dir = tempRepo({ '.gitignore': 'node_modules/\n', 'src/a.ts': 'export {};\n' });
    const options = { 'stop-check': { 'checks.stop': ['checker'] } };
    writeFiles(dir, {
      [`${BRAND.stateDir}/config.json`]: JSON.stringify({ preset: 'full', options }),
      'node_modules/checker/package.json': JSON.stringify({ name: 'checker', bin: './check.js' }),
      'node_modules/checker/check.js': `process.exit(${String(code)});\n`,
      'src/a.ts': 'export const a = 1;\n',
    });
    agreeTo(dir, ['checker']);
    fs.mkdirSync(path.join(dir, LOCAL, LEDGER));
    const context = { projectDir: fs.realpathSync.native(dir), home: tempDir() };
    return stopCheck.answer({ payload: { stop_hook_active: false } }, context);
  }

  it('sends Claude back after a failure all the same, and says nothing of a pass', () => {
    const [failed, passed] = [answerAfter(1), answerAfter(0)];
    expect(blockReason(failed)).toContain('stop check: "checker" exited 1 (try 1 of 3)');
    expect(blockReason(passed)).toBeUndefined();
    const note = expect.stringMatching(/checks\.json is not a regular file$/) as string;
    expect([failed, passed]).toMatchObject([{ note }, { note }]);
  });
});

const TOGETHER = 8;
// Loaded before the hook. It holds the hook back until all are ready, and counts the steps that the system refused.
const COUNTER = `import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const { GATE, NAME } = process.env;
const { existsSync, writeFileSync } = fs;
const refused = {};
for (const step of ['lstatSync', 'mkdirSync', 'openSync', 'readdirSync', 'renameSync', 'rmSync']) {
  const real = fs[step];
  fs[step] = (...args) => {
    try {
      return real(...args);
    } catch (error) {
      const key = step + ' ' + error.code;
      refused[key] = (refused[key] ?? 0) + 1;
      throw error;
    }
  };
}
syncBuiltinESMExports();
process.on('exit', () => writeFileSync(GATE + '/refused-' + NAME, JSON.stringify(refused)));
writeFileSync(GATE + '/ready-' + NAME, '');
const until = Date.now() + 60_000;
while (!existsSync(GATE + '/go') && Date.now() < until) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2);
}
`;

const ended = (child: ChildProcess): Promise<unknown> =>
  new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  });

/** Starts the built hook after a passed test, as Claude Code does, and holds it until the gate has a file `go`. */
function noting(dir: string, gate: string, name: string): ChildProcess {
  const hook = path.join(REPO_ROOT, 'dist/hooks/turn-checks.mjs');
  const counter = pathToFileURL(path.join(gate, 'counter.mjs')).href;
  const env = { ...process.env, CLAUDE_PROJECT_DIR: dir, GATE: gate, NAME: name };
  const child = spawn(process.execPath, ['--import', counter, hook], { cwd: dir, env, stdio: 'pipe' });
  const input = { hook_event_name: 'PostToolUse', tool_name: 'Bash', session_id: name, cwd: dir };
  child.stdin.end(JSON.stringify({ ...input, tool_input: { command: `vitest run part-${name}` } }));
  return child;
}

function refusals(gate: string): Record<string, number> {
  const sums: Record<string, number> = {};
  for (const name of fs.readdirSync(gate).filter((file) => file.startsWith('refused-'))) {
    const counts = JSON.parse(fs.readFileSync(path.join(gate, name), 'utf8')) as Record<string, number>;
    for (const [step, count] of Object.entries(counts)) sums[step] = (sums[step] ?? 0) + count;
  }
  return sums;
}

describe('eight hooks that note a check at the same moment', () => {
  it('all stand in the list, and leave nothing else behind', async () => {
    const [dir, gate] = [tempDir(), tempDir()];
    writeFiles(dir, { [LOCK]: lockOf() });
    writeFiles(gate, { 'counter.mjs': COUNTER });
    const names = Array.from({ length: TOGETHER }, (_, at) => String(at));
    const hooks = names.map((name) => noting(dir, gate, name)).map(ended);
    await vi.waitUntil(() => names.every((name) => fs.existsSync(path.join(gate, `ready-${name}`))), 60_000);
    fs.writeFileSync(path.join(gate, 'go'), '');
    await Promise.all(hooks);
    // The run on Windows answers with this line how often a file is refused there.
    process.stdout.write(`refused on ${process.platform}: ${JSON.stringify(refusals(gate))}\n`);
    const ledger = readLedger(dir);
    expect(ledger?.runs.map(({ session }) => session).sort()).toEqual(names);
    expect(localOf(dir)).toEqual(['.gitignore', LEDGER, 'noting']);
    expect(fs.readdirSync(path.join(dir, LOCAL, 'noting'))).toEqual([]);
  });
});
