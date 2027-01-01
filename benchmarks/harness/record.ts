import type { Credential } from './credential.js';
import { leakIn } from './leaks.js';
import type { Arm, Check, RunRecord, Scenario, Transcript } from './types.js';

/** What the harness knows about a run once its session has ended. */
export interface EndedRun {
  readonly mode: RunRecord['mode'];
  readonly paidBy: RunRecord['paidBy'];
  readonly commit: string;
  readonly date: string;
  readonly start: string;
  readonly plannedRuns: number;
  readonly scenario: Scenario;
  readonly arm: Arm;
  readonly run: number;
  readonly transcript: Transcript;
  readonly reason: string | undefined;
  readonly checks: readonly Check[];
  readonly chargedUsd: number;
}

type Measured = Pick<RunRecord, 'ended' | 'costUsd' | 'tokens' | 'turns' | 'durationMs'>;

const UNMEASURED: Measured = { ended: null, costUsd: null, tokens: null, turns: null, durationMs: null };

function measured(result: Transcript['result']): Measured {
  if (result === undefined) return UNMEASURED;
  const { subtype, costUsd, tokens, turns, durationMs } = result;
  return { ended: subtype, costUsd: costUsd ?? null, tokens, turns, durationMs };
}

/** The results line of a run, as an object. */
export function recordOf(ended: EndedRun): RunRecord {
  const { mode, paidBy, commit, date, start, plannedRuns, scenario, arm, run } = ended;
  const { transcript, reason, checks, chargedUsd } = ended;
  return {
    schema: 1,
    mode,
    madeUp: transcript.madeUp,
    paidBy,
    date,
    start,
    plannedRuns,
    scenario: scenario.id,
    arm,
    run,
    counted: reason === undefined,
    reason: reason ?? null,
    checks,
    hooks: transcript.hooks.map(({ event, name, outcome, exitCode }) => ({ event, name, outcome, exitCode })),
    ...measured(transcript.result),
    chargedUsd,
    model: transcript.model ?? null,
    claudeVersion: transcript.claudeVersion ?? null,
    commit,
  };
}

/**
 * Returns the line to save for a run. When it would hold a likely secret, `leak` names the kind of secret.
 * The line then keeps only the run's numbers, so that its cost is not lost.
 */
export function savedLine(record: RunRecord, used?: Credential): { line: string; leak?: string } {
  const line = JSON.stringify(record);
  const leak = leakIn(line, used?.value, used?.called);
  if (leak === undefined) return { line };
  const numbers: RunRecord = {
    ...record,
    counted: false,
    reason: `a result held a likely secret: ${leak}`,
    checks: [],
    hooks: [],
    ended: null,
    model: null,
    claudeVersion: null,
  };
  return { line: JSON.stringify(numbers), leak };
}

/** Says in one line how a run went. */
export function describeRun({ scenario, arm, run, counted, reason, checks }: RunRecord): string {
  const passed = checks.filter(({ pass }) => pass).length;
  const outcome = counted
    ? `${String(passed)} of ${String(checks.length)} checks passed`
    : `not counted: ${String(reason)}`;
  return `${scenario}, ${arm} the kit, run ${String(run)}: ${outcome}`;
}
