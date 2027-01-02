import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { main } from '../benchmarks/harness/cli.js';
import { liveCredential } from '../benchmarks/harness/credential.js';
import { isKitSessionStart } from '../benchmarks/harness/hook-log.js';
import { recordedSession } from '../benchmarks/harness/recorded.js';
import { type Plan, runBenchmark, type Summary } from '../benchmarks/harness/runs.js';
import type { RunRecord, Session } from '../benchmarks/harness/types.js';
import { scenario as smoke } from '../benchmarks/scenarios/smoke/scenario.js';
import { runScript, tempDir, writeFiles } from './helpers.js';

const PLAN: Plan = {
  mode: 'dry',
  scenarios: [smoke],
  runs: 1,
  limits: { capUsd: 5, perRunUsd: 1 },
  commit: 'c0ffee',
};
// The arm without the kit needs no build and no install, so tests that are not about the kit use only that arm.
const BARE = recordedSession();
const FAKE_KEY = ['not', 'a', 'real', 'key'].join('-');
const MANUAL_RUN = { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch' };

function run(plan: Plan, session: Session): Summary & { lines: string[]; said: string[] } {
  const lines: string[] = [];
  const said: string[] = [];
  const summary = runBenchmark(plan, session, {
    result: (line) => lines.push(line),
    progress: (text) => said.push(text),
  });
  return { ...summary, lines, said };
}

/** Plays the bare recording for every run, with its result's cost replaced. */
const costing =
  (cost: unknown): Session =>
  (request) => {
    const { stream } = BARE({ ...request, arm: 'without' });
    return { stream: stream.replace('"total_cost_usd":0.03', `"total_cost_usd":${JSON.stringify(cost)}`) };
  };

function bench(args: readonly string[], env: NodeJS.ProcessEnv = {}) {
  const written = { stdout: '', stderr: '' };
  const code = main(args, {
    env,
    stdout: (text) => (written.stdout += text),
    stderr: (text) => (written.stderr += text),
  });
  return { code, ...written };
}

describe('a dry run', () => {
  it('installs the kit in one arm only, plays both sessions, grades them and writes one line each', () => {
    const settings: Record<string, boolean> = {};
    const { lines, stopped } = run(PLAN, (request) => {
      settings[request.arm] = existsSync(path.join(request.project.dir, '.claude/settings.json'));
      return BARE(request);
    });
    const records = lines.map((line) => JSON.parse(line) as RunRecord);
    expect(settings).toEqual({ with: true, without: false });
    expect(records.map(({ arm, counted, mode }) => [arm, counted, mode])).toEqual([
      ['with', true, 'dry'],
      ['without', true, 'dry'],
    ]);
    expect(records.flatMap(({ checks }) => checks).every(({ pass }) => pass)).toBe(true);
    expect(lines.join('\n')).not.toContain('The project uses vitest');
    expect(stopped).toBeUndefined();
  });

  it('recognises what the kit’s real session-start hook prints in the project it made', () => {
    let stdout = '';
    run(PLAN, (request) => {
      if (request.arm === 'with') {
        const cwd = request.project.dir;
        const env = { CLAUDE_PROJECT_DIR: cwd };
        stdout = runScript('dist/hooks/session-start.mjs', {
          payload: { cwd, source: 'startup' },
          cwd,
          env,
        }).stdout;
      }
      return BARE(request);
    });
    const entry = {
      event: 'SessionStart',
      name: 'SessionStart:startup',
      outcome: 'success',
      exitCode: 0,
      stdout,
    };
    expect(isKitSessionStart(entry)).toBe(true);
  });

  it('starts each project as a clean commit and removes it afterwards', () => {
    const folders: string[] = [];
    run(PLAN, (request) => {
      const { dir, env } = request.project;
      folders.push(dir);
      expect(execFileSync('git', ['status', '--porcelain'], { cwd: dir, env, encoding: 'utf8' })).toBe('');
      return BARE(request);
    });
    expect(folders).toHaveLength(2);
    expect(folders.filter((dir) => existsSync(dir))).toEqual([]);
  });

  it('lets the arms take turns going first', () => {
    const { records } = run({ ...PLAN, runs: 2 }, costing(0));
    expect(records.map(({ arm }) => arm)).toEqual(['with', 'without', 'without', 'with']);
  });

  it('names its start and the planned runs in every line, and another start in the next benchmark', () => {
    const plan = { ...PLAN, runs: 9, limits: { capUsd: 4, perRunUsd: 1 } };
    const [first, second] = [run(plan, costing(1)).records, run(plan, costing(1)).records];
    expect(first.map(({ plannedRuns }) => plannedRuns)).toEqual([9, 9]);
    expect(new Set(first.map(({ start }) => start)).size).toBe(1);
    expect(second[0]?.start).not.toBe(first[0]?.start);
  });
});

describe('the limits of a benchmark', () => {
  it('stops before a run that could pass the cap', () => {
    const { records, stopped, spentUsd } = run({ ...PLAN, runs: 9 }, costing(1.6));
    expect(records).toHaveLength(2);
    expect(spentUsd).toBeCloseTo(3.2);
    expect(stopped).toContain('budget cap');
  });

  it('stops after a run whose cost is unknown', () => {
    const { records, stopped } = run({ ...PLAN, runs: 9 }, costing(null));
    expect(records).toHaveLength(1);
    expect(stopped).toContain('unknown');
  });

  it('leaves the arms even when the cap stops it, though one more run would fit', () => {
    const { records } = run({ ...PLAN, runs: 9, limits: { capUsd: 6, perRunUsd: 1 } }, costing(1));
    expect(records.map(({ arm }) => arm)).toEqual(['with', 'without', 'without', 'with']);
  });

  it('starts no run of either arm once the time is up', () => {
    const answers = [false, true];
    const { records, stopped } = run({ ...PLAN, runs: 9, timeUp: () => answers.shift() ?? true }, BARE);
    expect(records).toHaveLength(2);
    expect(stopped).toContain('too little time');
  });

  it.each<[string, Partial<Plan>, Session]>([
    ['no run', { claudeVersion: '9.9.9' }, BARE],
    ['no run with the kit', {}, costing(0)],
  ])('stops after two pairs in which %s counts', (_, change, session) => {
    const { records, stopped } = run({ ...PLAN, runs: 9, ...change }, session);
    expect(records).toHaveLength(4);
    expect(stopped).toContain('no run of one arm counts');
  });

  it('goes on after two pairs in which each arm has a run that counts', () => {
    let sessions = 0;
    const plan = { ...PLAN, runs: 3, limits: { capUsd: 20, perRunUsd: 1 } };
    const { records, stopped } = run(plan, (request) => {
      sessions += 1;
      return { ...BARE(request), ...(sessions <= 2 ? { killed: 'ETIMEDOUT' } : {}) };
    });
    expect(records.map(({ counted }) => counted)).toEqual([false, false, true, true, true, true]);
    expect(stopped).toBeUndefined();
  });

  it('writes a run that does not count, ungraded and with its reason', () => {
    const { records } = run(PLAN, costing(1));
    expect(records[0]).toMatchObject({ arm: 'with', counted: false, checks: [], costUsd: 1, chargedUsd: 1 });
    expect(records[0]?.reason).toContain('does not prove');
  });

  it.each([
    ['was killed', { killed: 'ETIMEDOUT' }, 'killed: ETIMEDOUT'],
    ['exited with an error', { exitCode: 1 }, 'exited with code 1'],
  ])('never counts a session that %s, though it printed a good result', (_, ended, reason) => {
    const { records } = run(PLAN, (request) => ({ ...BARE(request), ...ended }));
    expect(records.map(({ counted }) => counted)).toEqual([false, false]);
    expect(records[0]).toMatchObject({ costUsd: 0.03, chargedUsd: 2, checks: [] });
    expect(records[0]?.reason).toContain(reason);
  });

  it('counts a run that reached its own limit even if that is an error exit, but not one that was killed', () => {
    const atLimit =
      (ended: object): Session =>
      (request) => ({
        stream: BARE(request).stream.replace('"subtype":"success"', '"subtype":"error_max_turns"'),
        ...ended,
      });
    expect(run(PLAN, atLimit({ exitCode: 1 })).records.every(({ counted }) => counted)).toBe(true);
    expect(run(PLAN, atLimit({ killed: 'SIGKILL' })).records.some(({ counted }) => counted)).toBe(false);
  });
});

describe('what a paid session leaves behind', () => {
  it('is saved before the next session starts', () => {
    const lines: string[] = [];
    const savedBefore: number[] = [];
    const session: Session = (request) => {
      savedBefore.push(lines.length);
      return BARE(request);
    };
    const sink = { result: (line: string) => lines.push(line), progress: () => undefined };
    runBenchmark(PLAN, session, sink);
    expect(savedBefore).toEqual([0, 1]);
  });

  it('is saved while the project still exists, so a failing clean-up cannot lose it', () => {
    let dir = '';
    const existed: boolean[] = [];
    const session: Session = (request) => {
      dir = request.project.dir;
      return BARE(request);
    };
    const sink = { result: () => existed.push(existsSync(dir)), progress: () => undefined };
    runBenchmark(PLAN, session, sink);
    expect(existed).toEqual([true, true]);
  });

  it('is saved as not counted when the grader throws, and the benchmark goes on', () => {
    const broken = {
      ...smoke,
      grade: () => {
        throw new Error('no such file');
      },
    };
    const { records, lines } = run({ ...PLAN, scenarios: [broken] }, BARE);
    expect(lines).toHaveLength(2);
    expect(records[0]).toMatchObject({ counted: false, costUsd: 0.03, checks: [] });
    expect(records[0]?.reason).toBe('the grader failed: no such file');
  }, 120_000);

  it('does not count a run on another version than the pinned one', () => {
    const { records } = run({ ...PLAN, claudeVersion: '9.9.9' }, BARE);
    expect(records.map(({ reason }) => reason)).toEqual(
      Array(2).fill('Claude Code is not the pinned version 9.9.9'),
    );
  });

  it.each([
    ['ANTHROPIC_API_KEY', 'the API key in use'],
    ['CLAUDE_CODE_OAUTH_TOKEN', "the plan's token in use"],
  ])('keeps only the numbers of a run whose result holds the value of %s, and stops', (variable, called) => {
    const lines: string[] = [];
    const leaking: Session = (request) => ({
      stream: BARE(request).stream.replaceAll('"model":"recorded"', `"model":"${FAKE_KEY}"`),
    });
    const sink = { result: (line: string) => lines.push(line), progress: () => undefined };
    const credential = liveCredential({ ...MANUAL_RUN, [variable]: FAKE_KEY });
    expect(() => runBenchmark({ ...PLAN, credential }, leaking, sink)).toThrow(called);
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain(FAKE_KEY);
    expect(JSON.parse(lines[0] ?? '')).toMatchObject({ counted: false, costUsd: 0.03, model: null });
  });
});

describe('npm run bench', () => {
  it('writes the results to a new file that check then passes', () => {
    const out = path.join(tempDir(), 'results.jsonl');
    expect(bench(['--scenario', 'smoke', '--out', out])).toMatchObject({ code: 0, stdout: '' });
    expect(readFileSync(out, 'utf8').trimEnd().split('\n')).toHaveLength(2);
    expect(bench(['check', out]).code).toBe(0);
    expect(bench(['--out', out])).toMatchObject({ code: 1 });
  });

  it('ends with 1 when it stopped early, though its runs count', () => {
    const { code, stderr } = bench(['--scenario', 'smoke', '--runs', '2', '--cap-usd', '4']);
    expect(stderr).toContain('2 of 4 runs done, 2 counted');
    expect(stderr).toContain('Stopped early');
    expect(code).toBe(1);
  });

  it('fails check on a file with a likely secret', () => {
    const dir = tempDir();
    writeFiles(dir, { 'r.jsonl': `${JSON.stringify({ note: `ghp_${'a'.repeat(36)}` })}\n` });
    expect(bench(['check', path.join(dir, 'r.jsonl')])).toMatchObject({ code: 1 });
  });

  it('never starts a live run on a developer’s machine, even with a key', () => {
    const { code, stderr } = bench(['--live'], { ANTHROPIC_API_KEY: FAKE_KEY });
    expect(code).toBe(1);
    expect(stderr).toContain('by hand');
    expect(stderr).not.toContain(FAKE_KEY);
  });

  it.each(['cap-usd', 'per-run-usd', 'model', 'claude-version', 'kit-version', 'out', 'conversations'])(
    'needs --%s for a live run',
    (missing) => {
      const values = {
        'cap-usd': '2',
        'per-run-usd': '1',
        model: 'm',
        'claude-version': '1.2.3',
        'kit-version': '1.2.3',
        out: 'unused',
        conversations: 'unused',
      };
      const args = Object.entries(values).flatMap(([name, value]) =>
        name === missing ? [] : [`--${name}`, value],
      );
      const { code, stderr } = bench(['--live', ...args], { ...MANUAL_RUN, ANTHROPIC_API_KEY: FAKE_KEY });
      expect(code).toBe(1);
      expect(stderr).toContain(`needs --${missing}`);
    },
  );

  it.each([
    [['--runs', '0'], 'whole number'],
    [['--cap-usd', '1e9'], 'plain number'],
    [['--cap-usd', '1000000', '--runs', '99'], 'at most US$50'],
    [['--scenario', 'nope'], 'no scenario nope'],
    [['--live', '--dev'], 'Choose one of'],
    [['--probe'], 'by hand'],
    [['--dev', '--runs', '4'], 'at most 3 runs per arm'],
    [['--dev', '--scenario', 'smoke', '--scenario', 'reuse'], 'may not touch reuse'],
    [['--dev'], 'by hand'],
    [['publish'], 'Unknown command'],
  ])('refuses %j', (args, message) => {
    expect(bench(args)).toMatchObject({ code: 1, stderr: expect.stringContaining(message) as string });
  });
});
