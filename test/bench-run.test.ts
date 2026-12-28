import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { claudeSession, liveKey } from '../benchmarks/harness/claude.js';
import { main } from '../benchmarks/harness/cli.js';
import { isKitSessionStart } from '../benchmarks/harness/hook-log.js';
import { cleanEnv } from '../benchmarks/harness/project.js';
import { recordedSession } from '../benchmarks/harness/recorded.js';
import { type Plan, runBenchmark, type Summary } from '../benchmarks/harness/runs.js';
import type { RunRecord, Session } from '../benchmarks/harness/types.js';
import { scenario as smoke } from '../benchmarks/scenarios/smoke/scenario.js';
import { runScript, stubEnv, tempDir, writeFiles } from './helpers.js';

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
    run({ ...PLAN, limits: { capUsd: 2, perRunUsd: 1 } }, (request) => {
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

  it('writes a run that does not count, ungraded and with its reason', () => {
    const { records } = run({ ...PLAN, limits: { capUsd: 2, perRunUsd: 1 } }, costing(1));
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ arm: 'with', counted: false, checks: [], costUsd: 1 });
    expect(records[0]?.reason).toContain('does not prove');
  });

  it('does not count a run on another version than the pinned one', () => {
    const { records } = run({ ...PLAN, claudeVersion: '9.9.9' }, BARE);
    expect(records.map(({ reason }) => reason)).toEqual(
      Array(2).fill('Claude Code is not the pinned version 9.9.9'),
    );
  });

  it('writes no line that holds the key', () => {
    const lines: string[] = [];
    const leaking: Session = (request) => ({
      stream: BARE(request).stream.replaceAll('"model":"recorded"', `"model":"${FAKE_KEY}"`),
    });
    const sink = { result: (line: string) => lines.push(line), progress: () => undefined };
    expect(() => runBenchmark({ ...PLAN, key: FAKE_KEY }, leaking, sink)).toThrow('likely secret');
    expect(lines).toEqual([]);
  });
});

describe('a live session', () => {
  const STAND_IN = [
    "const prompt = require('node:fs').readFileSync(0, 'utf8');",
    "if (process.argv.includes('noisy')) process.stderr.write('key ' + process.env.ANTHROPIC_API_KEY);",
    'process.stdout.write(JSON.stringify({ args: process.argv.slice(2), prompt, env: process.env }));',
  ].join('\n');

  function standIn(model: string): ReturnType<Session> {
    const dir = tempDir();
    writeFiles(dir, { 'claude.cjs': STAND_IN });
    const command = [process.execPath, path.join(dir, 'claude.cjs')] as const;
    const session = claudeSession({ key: FAKE_KEY, model, perRunUsd: 0.5, command });
    return session({ scenario: smoke, arm: 'without', project: { dir, env: cleanEnv(dir) } });
  }

  it('gets the key only in its environment, the prompt on stdin and its cost limit', () => {
    stubEnv('OTHER_SECRET', 'must stay here');
    const got = JSON.parse(standIn('some-model').stream) as {
      args: string[];
      prompt: string;
      env: Record<string, string>;
    };
    expect(got.env.ANTHROPIC_API_KEY).toBe(FAKE_KEY);
    expect(got.env.CLAUDE_CODE_SUBPROCESS_ENV_SCRUB).toBe('1');
    expect(got.env).not.toHaveProperty('OTHER_SECRET');
    expect(got.args.join(' ')).not.toContain(FAKE_KEY);
    expect(got.args.join(' ')).toContain('--max-budget-usd 0.5');
    expect(got.args).toContain('--include-hook-events');
    expect(got.prompt).toBe(smoke.prompt);
  });

  it('hides what the program says when it holds the key', () => {
    const { problem } = standIn('noisy');
    expect(problem).toContain('the API key in use');
    expect(problem).not.toContain(FAKE_KEY);
  });

  it('takes the key only in a workflow run a person started', () => {
    expect(liveKey({ ...MANUAL_RUN, ANTHROPIC_API_KEY: FAKE_KEY })).toBe(FAKE_KEY);
    expect(() => liveKey({ ANTHROPIC_API_KEY: FAKE_KEY })).toThrow('by hand');
    const onPush = { ...MANUAL_RUN, GITHUB_EVENT_NAME: 'push', ANTHROPIC_API_KEY: FAKE_KEY };
    expect(() => liveKey(onPush)).toThrow('by hand');
    expect(() => liveKey(MANUAL_RUN)).toThrow('empty');
  });
});

describe('npm run bench', () => {
  it('writes the results to a new file that check then passes', () => {
    const out = path.join(tempDir(), 'results.jsonl');
    expect(bench(['--out', out])).toMatchObject({ code: 0, stdout: '' });
    expect(readFileSync(out, 'utf8').trimEnd().split('\n')).toHaveLength(2);
    expect(bench(['check', out]).code).toBe(0);
    expect(bench(['--out', out])).toMatchObject({ code: 1 });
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

  it.each(['cap-usd', 'per-run-usd', 'model', 'claude-version', 'out'])(
    'needs --%s for a live run',
    (missing) => {
      const values = {
        'cap-usd': '2',
        'per-run-usd': '1',
        model: 'm',
        'claude-version': '1.2.3',
        out: 'unused',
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
    [['--scenario', 'nope'], 'no scenario nope'],
    [['publish'], 'Unknown command'],
  ])('refuses %j', (args, message) => {
    expect(bench(args)).toMatchObject({ code: 1, stderr: expect.stringContaining(message) as string });
  });
});
