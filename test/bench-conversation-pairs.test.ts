import { describe, expect, it } from 'vitest';
import { recordedSession } from '../benchmarks/harness/recorded.js';
import { type Plan, runBenchmark } from '../benchmarks/harness/runs.js';
import type { Arm, RunRecord, Session } from '../benchmarks/harness/types.js';
import { scenario as smoke } from '../benchmarks/scenarios/smoke/scenario.js';

const PLAN: Plan = {
  mode: 'dry',
  scenarios: [smoke],
  runs: 1,
  limits: { capUsd: 5, perRunUsd: 1 },
  commit: 'c0ffee',
};
const RECORDED = recordedSession();

interface Saved {
  readonly arm: Arm;
  readonly counted: boolean;
  readonly sessions: readonly unknown[];
}

/** Plays the recordings, with the result of one arm changed, and returns what was saved of each run. */
function start(arm: Arm, change: object, plan: Plan = PLAN) {
  const session: Session = (request) => {
    const { stream } = RECORDED(request);
    if (request.arm !== arm) return { stream };
    const lines = stream.trimEnd().split('\n');
    const result = { ...(JSON.parse(lines.at(-1) ?? '') as object), ...change };
    return { stream: [...lines.slice(0, -1), JSON.stringify(result)].join('\n') };
  };
  const saved: Saved[] = [];
  const { records } = runBenchmark(plan, session, {
    result: () => undefined,
    progress: () => undefined,
    conversations: { save: (line) => saved.push(JSON.parse(line) as Saved), empty: () => undefined },
  });
  const countedIn = (own: readonly (RunRecord | Saved)[]) => own.map((each) => [each.arm, each.counted]);
  return {
    harness: countedIn(records),
    saved: countedIn(saved),
    sessions: saved.map((each) => each.sessions),
  };
}

describe('the conversation of a run that only the verdict leaves out', () => {
  it('stays back when its partner met the account’s limit', () => {
    const atLimit = { is_error: true, result: "You've hit your weekly limit" };
    const { harness, saved, sessions } = start('without', atLimit);
    expect(harness).toEqual([
      ['with', true],
      ['without', false],
    ]);
    expect(saved).toEqual([
      ['with', false],
      ['without', false],
    ]);
    expect(sessions).toEqual([[], []]);
  });

  it('stays back when the start stopped before its partner', () => {
    const limits = { capUsd: 4, perRunUsd: 1 };
    const { harness, sessions } = start('with', { total_cost_usd: 2.5 }, { ...PLAN, limits });
    expect(harness).toEqual([['with', true]]);
    expect(sessions).toEqual([[]]);
  });

  it.each([
    ['tokens', { modelUsage: {} }],
    ['cost', { total_cost_usd: null }],
  ])('stays back when Claude Code named no %s', (_, change) => {
    const { harness, saved } = start('without', change);
    expect(harness).toContainEqual(['without', true]);
    expect(saved).toContainEqual(['without', false]);
  });

  it('is saved when both runs count, and when only its partner has a fault of its own', () => {
    expect(start('without', {}).sessions.map((each) => each.length)).toEqual([1, 1]);
    const broken = start('without', { is_error: true, result: 'Overloaded' });
    expect(broken.sessions.map((each) => each.length)).toEqual([1, 0]);
  });
});
