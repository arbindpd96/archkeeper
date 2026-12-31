import { leakIn } from './leaks.js';
import type { Arm, Check, RunRecord, Scenario, Transcript } from './types.js';

/** What the harness knows about a run once its session has ended. */
export interface EndedRun {
  readonly mode: RunRecord['mode'];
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
  const { mode, commit, date, start, plannedRuns, scenario, arm, run } = ended;
  const { transcript, reason, checks, chargedUsd } = ended;
  return {
    schema: 1,
    mode,
    madeUp: transcript.madeUp,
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
 * The line to save for a run. When a text from the session holds a likely secret, `leak` names its kind and the line
 * keeps only the run's numbers, so what the run cost is never lost and the secret is never written.
 */
export function savedLine(record: RunRecord, key: string | undefined): { line: string; leak?: string } {
  const line = JSON.stringify(record);
  const leak = leakIn(line, key);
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
