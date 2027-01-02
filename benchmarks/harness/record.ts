import type { Credential } from './credential.js';
import { leakIn } from './leaks.js';
import { toolCounts } from './run-facts.js';
import type { HeldRun } from './steps.js';
import type { Arm, Check, RunRecord, Scenario, Transcript } from './types.js';

/** What the harness knows about a run once its sessions have ended. */
export interface EndedRun {
  readonly mode: RunRecord['mode'];
  readonly paidBy: RunRecord['paidBy'];
  readonly kit: RunRecord['kit'];
  readonly kitIntegrity: RunRecord['kitIntegrity'];
  readonly commit: string;
  readonly date: string;
  readonly start: string;
  readonly plannedRuns: number;
  readonly scenario: Scenario;
  readonly arm: Arm;
  readonly run: number;
  readonly held: HeldRun;
  /** Why the run does not count: a fault of a session or of the grader. */
  readonly reason: string | undefined;
  readonly checks: readonly Check[];
  readonly chargedUsd: number;
}

type Measured = Pick<RunRecord, 'costUsd' | 'tokens' | 'turns' | 'durationMs'>;

const UNMEASURED: Measured = { costUsd: null, tokens: null, turns: null, durationMs: null };

function measured(result: Transcript['result']): Measured {
  if (result === undefined) return UNMEASURED;
  const { costUsd, tokens, turns, durationMs } = result;
  return { costUsd: costUsd ?? null, tokens, turns, durationMs };
}

/** The results line of a run, as an object. */
export function recordOf(ended: EndedRun): RunRecord {
  const { mode, paidBy, kit, commit, date, start, plannedRuns, scenario, arm, run } = ended;
  const { held, reason, checks, chargedUsd, kitIntegrity } = ended;
  const { transcript } = held;
  return {
    schema: 2,
    mode,
    madeUp: transcript.madeUp,
    paidBy,
    date,
    start,
    plannedRuns,
    scenario: scenario.id,
    arm,
    run,
    steps: held.steps,
    counted: reason === undefined,
    reason: reason ?? null,
    checks,
    hooks: transcript.hooks.map(({ event, name, outcome, exitCode }) => ({ event, name, outcome, exitCode })),
    tools: toolCounts(transcript.toolUses),
    ended: held.ended,
    ...measured(transcript.result),
    chargedUsd,
    model: transcript.model ?? null,
    claudeVersion: transcript.claudeVersion ?? null,
    kit,
    kitIntegrity,
    commit,
  };
}

/**
 * Returns what to save for a run. When its line would hold a likely secret, `leak` names the kind of secret.
 * Then only the run's numbers are left, so that its cost is not lost.
 */
export function publicRecord(record: RunRecord, used?: Credential): { saved: RunRecord; leak?: string } {
  const leak = leakIn(JSON.stringify(record), used?.value, used?.called);
  if (leak === undefined) return { saved: record };
  const saved: RunRecord = {
    ...record,
    counted: false,
    reason: `a result held a likely secret: ${leak}`,
    checks: [],
    hooks: [],
    tools: {},
    ended: null,
    model: null,
    claudeVersion: null,
  };
  return { saved, leak };
}

/** Says in one line how a run went. */
export function describeRun({ scenario, arm, run, counted, reason, checks }: RunRecord): string {
  const passed = checks.filter(({ pass }) => pass).length;
  const outcome = counted
    ? `${String(passed)} of ${String(checks.length)} checks passed`
    : `not counted: ${String(reason)}`;
  return `${scenario}, ${arm} the kit, run ${String(run)}: ${outcome}`;
}
