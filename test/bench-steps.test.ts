import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { recordedSession } from '../benchmarks/harness/recorded.js';
import { runBenchmark } from '../benchmarks/harness/runs.js';
import { holdRun, type HeldRun, requestsOf } from '../benchmarks/harness/steps.js';
import type { Arm, RunRecord, Scenario, SessionEnd, SessionRequest } from '../benchmarks/harness/types.js';
import { scenario as smoke } from '../benchmarks/scenarios/smoke/scenario.js';
import { BRAND } from '../src/core/brand.js';
import { REPO_ROOT, tempDir, writeFiles } from './helpers.js';

const STEPS = ['Plan it.', 'Build it.'];
const TWO_STEPS: Scenario = { ...smoke, prompt: 'Plan it.', steps: STEPS };
const RESULT = { subtype: 'success', is_error: false, total_cost_usd: 0.3, num_turns: 2, duration_ms: 1000 };
const KIT_START = JSON.stringify({
  hookSpecificOutput: { additionalContext: `${BRAND.displayName} feature memory: none` },
});
const KIT_HOOK = {
  type: 'system',
  subtype: 'hook_response',
  hook_event: 'SessionStart',
  outcome: 'success',
  exit_code: 0,
  stdout: KIT_START,
};

/** A session's stream: its start, `events`, and a result that `result` changes. */
function streamOf(result: object = {}, events: readonly object[] = []): string {
  const usage = {
    m: { inputTokens: 10, outputTokens: 5, cacheReadInputTokens: 3, cacheCreationInputTokens: 1 },
  };
  const start = { type: 'system', subtype: 'init', claude_code_version: '1.2.3', model: 'm' };
  const end = { type: 'result', ...RESULT, modelUsage: usage, ...result };
  return [start, ...events, end].map((event) => JSON.stringify(event)).join('\n');
}

/** Holds a run of two sessions that end as told, and returns it with the requests it made. */
function held(ends: readonly SessionEnd[], arm: Arm = 'without'): HeldRun & { asked: SessionRequest[] } {
  const asked: SessionRequest[] = [];
  const session = (request: SessionRequest): SessionEnd => {
    asked.push(request);
    return ends[request.step - 1] ?? { stream: '' };
  };
  const holding = { session, perRunUsd: 1, progress: () => undefined };
  const project = { dir: tempDir(), env: {} };
  return { ...holdRun(holding, TWO_STEPS, arm, project), asked };
}

describe('a run over two sessions', () => {
  it('types each request into a session of its own, in the same project and home', () => {
    const { asked } = held([{ stream: streamOf() }, { stream: streamOf() }]);
    expect(asked.map(({ prompt, step }) => [step, prompt])).toEqual([
      [1, 'Plan it.'],
      [2, 'Build it.'],
    ]);
    expect(asked[1]?.project).toBe(asked[0]?.project);
  });

  it('sums cost, tokens, turns and time', () => {
    const run = held([{ stream: streamOf() }, { stream: streamOf({ num_turns: 5 }) }]);
    expect(run).toMatchObject({ steps: 2, ended: 'success', reason: undefined, failed: false });
    expect(run.transcript.result).toMatchObject({
      costUsd: 0.6,
      turns: 7,
      durationMs: 2000,
      tokens: { input: 20, output: 10, cacheRead: 6, cacheCreation: 2 },
    });
  });

  it.each([
    ['time', { duration_ms: undefined }, { durationMs: 0 }],
    ['tokens', { modelUsage: {} }, { tokens: { input: 0, output: 0, cacheRead: 0, cacheCreation: 0 } }],
  ])('knows no %s for the run when one session named none', (_, missing, sum) => {
    const run = held([{ stream: streamOf() }, { stream: streamOf(missing) }]);
    expect(run.transcript.result).toMatchObject(sum);
  });

  it('gives the second session only what the first left of the run’s cost limit', () => {
    const { asked } = held([{ stream: streamOf() }, { stream: streamOf() }]);
    expect(asked.map(({ capUsd }) => capUsd)).toEqual([1, 0.7]);
  });

  it('ends at its cost limit, and still counts, when the first session left nothing', () => {
    const run = held([{ stream: streamOf({ total_cost_usd: 1.2 }) }]);
    expect(run).toMatchObject({ steps: 1, ended: 'error_max_budget_usd', reason: undefined });
  });

  it('goes on after a first session that reached its turn limit, as a person would', () => {
    const atLimit = { stream: streamOf({ subtype: 'error_max_turns', is_error: true }), exitCode: 1 };
    expect(held([atLimit, { stream: streamOf() }])).toMatchObject({ steps: 2, reason: undefined });
  });

  it.each<[string, SessionEnd, string]>([
    ['fails', { stream: streamOf(), exitCode: 1 }, 'session 1: Claude Code exited with code 1'],
    ['is killed', { stream: '', killed: 'ETIMEDOUT' }, 'session 1: the session was killed: ETIMEDOUT'],
    ['names no cost', { stream: streamOf({ total_cost_usd: null }) }, 'session 1: Claude Code named no cost'],
  ])('ends when the first session %s', (_, end, reason) => {
    const run = held([end, { stream: streamOf() }]);
    expect(run.steps).toBe(1);
    expect(run.reason).toContain(reason);
  });

  it('has no total cost when its second session names none', () => {
    const run = held([{ stream: streamOf() }, { stream: '', killed: 'SIGKILL' }]);
    expect(run.transcript.result?.costUsd).toBeUndefined();
    expect(run).toMatchObject({ steps: 2, failed: true });
  });

  it('needs the hook log to prove the kit in every session', () => {
    const proven = { stream: streamOf({}, [KIT_HOOK]) };
    expect(held([proven, proven], 'with').reason).toBeUndefined();
    expect(held([proven, { stream: streamOf() }], 'with').reason).toBe(
      'session 2: the hook log does not prove that the kit was active',
    );
  });

  it('refuses a scenario whose prompt is not its first step', () => {
    expect(requestsOf(TWO_STEPS)).toEqual(STEPS);
    expect(() => requestsOf({ ...TWO_STEPS, prompt: 'Other.' })).toThrow('the first of its steps');
  });
});

describe('a dry run over two sessions', () => {
  it('plays step-1 and then step-2, each with the files it wrote', () => {
    const scenarios = tempDir();
    const project = { dir: tempDir(), env: {} };
    writeFiles(scenarios, {
      'smoke/recorded/without/step-1/stream.jsonl': 'first',
      'smoke/recorded/without/step-1/project/a.txt': 'a',
      'smoke/recorded/without/step-2/stream.jsonl': 'second',
      'smoke/recorded/without/step-2/project/b.txt': 'b',
    });
    const session = recordedSession(scenarios);
    const request = { scenario: TWO_STEPS, arm: 'without', project, prompt: '', capUsd: 1 } as const;
    expect(session({ ...request, step: 1 }).stream).toBe('first');
    expect(existsSync(path.join(project.dir, 'b.txt'))).toBe(false);
    expect(session({ ...request, step: 2 }).stream).toBe('second');
    expect(['a.txt', 'b.txt'].map((file) => readFileSync(path.join(project.dir, file), 'utf8'))).toEqual([
      'a',
      'b',
    ]);
  });
});

describe('the account’s limit', () => {
  const failed = { is_error: true, total_cost_usd: 0 };
  const rejected = { type: 'rate_limit_event', rate_limit_info: { status: 'rejected' } };

  it.each<[string, string]>([
    [
      'the plan’s session limit',
      streamOf({ ...failed, result: "You've hit your session limit · resets 3:45pm" }),
    ],
    ['a spend limit', streamOf({ ...failed, result: "You've hit your org's monthly spend limit" })],
    ['a used-up balance', streamOf({ ...failed, result: 'Credit balance is too low' })],
    ['a rejected request', streamOf(failed, [rejected])],
    ['a billing error', streamOf(failed, [{ type: 'assistant', error: 'billing_error' }])],
  ])('is recognised from %s', (_, stream) => {
    expect(held([{ stream, exitCode: 1 }])).toMatchObject({
      steps: 1,
      ended: 'account_limit',
      reason: "session 1: the account's limit was reached",
    });
  });

  it.each<[string, string]>([
    ['a session that went on and ended well', streamOf({}, [rejected])],
    ['an answer that only talks about one', streamOf({ result: "You've hit your session limit" })],
    ['a busy server', streamOf({ ...failed, result: 'Server is temporarily limiting requests' })],
  ])('is not what ended %s', (_, stream) => {
    expect(held([{ stream }, { stream }]).ended).not.toBe('account_limit');
  });

  it('ends the start at once, between the arms too, and the line says so', () => {
    const records: RunRecord[] = [];
    const sink = {
      result: (line: string) => records.push(JSON.parse(line) as RunRecord),
      progress: () => undefined,
    };
    const limits = { capUsd: 40, perRunUsd: 1 };
    const plan = { mode: 'dry', scenarios: [smoke], runs: 9, limits, commit: 'c0ffee' } as const;
    const atLimit = { stream: streamOf({ ...failed, result: "You've hit your weekly limit" }), exitCode: 1 };
    const { stopped } = runBenchmark(plan, () => atLimit, sink);
    expect(stopped).toContain("the account's limit was reached");
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ counted: false, ended: 'account_limit', steps: 1 });
  });

  it('stops a start whose very last session it ended', () => {
    const recorded = path.join(REPO_ROOT, 'benchmarks/scenarios/smoke/recorded/without/stream.jsonl');
    const well = readFileSync(recorded, 'utf8');
    const limits = { capUsd: 4, perRunUsd: 1 };
    const plan = { mode: 'dry', scenarios: [smoke], runs: 1, limits, commit: 'c0ffee' } as const;
    const atLimit = streamOf({ ...failed, result: "You've hit your weekly limit" });
    const sink = { result: () => undefined, progress: () => undefined };
    const { records, stopped } = runBenchmark(
      plan,
      ({ arm }) => ({ stream: arm === 'with' ? well : atLimit }),
      sink,
    );
    expect(records).toHaveLength(2);
    expect(stopped).toContain("the account's limit was reached");
  });
});
