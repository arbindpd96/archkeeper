import { createBudget, type Limits } from './budget.js';
import { gradeRun } from './grading.js';
import { invalidReason } from './hook-log.js';
import { leakIn } from './leaks.js';
import { withProject } from './project.js';
import { parseTranscript } from './transcript.js';
import type { Arm, Check, RunRecord, Scenario, Session, Transcript } from './types.js';

/** What a benchmark runs, and its limits. */
export interface Plan {
  readonly mode: RunRecord['mode'];
  readonly scenarios: readonly Scenario[];
  readonly runs: number;
  readonly limits: Limits;
  readonly commit: string;
  /** The pinned Claude Code version; a run on any other does not count. */
  readonly claudeVersion?: string | undefined;
  /** The API key in use, only so that no result line can hold it. */
  readonly key?: string | undefined;
}

/** Where the harness writes: one JSON line per run, and what a person reads. */
export interface Sink {
  readonly result: (line: string) => void;
  readonly progress: (text: string) => void;
}

/** What a benchmark did. `stopped` says why it ended early, if it did. */
export interface Summary {
  readonly planned: number;
  readonly records: readonly RunRecord[];
  readonly spentUsd: number;
  readonly stopped: string | undefined;
}

interface Slot {
  readonly scenario: Scenario;
  readonly arm: Arm;
  readonly run: number;
}

// Whole rounds, so an early stop leaves the arms even. The arm that goes first alternates, since the second can read
// what the first put in the prompt cache and would always look cheaper.
function slots({ scenarios, runs }: Plan): Slot[] {
  return Array.from({ length: runs }, (_, index) => index + 1).flatMap((run) => {
    const arms: readonly Arm[] = run % 2 === 1 ? ['with', 'without'] : ['without', 'with'];
    return scenarios.flatMap((scenario) => arms.map((arm) => ({ scenario, arm, run })));
  });
}

function reasonFor(plan: Plan, arm: Arm, transcript: Transcript): string | undefined {
  const reason = invalidReason(arm, transcript);
  if (reason !== undefined) return reason;
  if (plan.claudeVersion === undefined || plan.claudeVersion === transcript.claudeVersion) return undefined;
  return `Claude Code is not the pinned version ${plan.claudeVersion}`;
}

interface Graded {
  readonly transcript: Transcript;
  readonly reason: string | undefined;
  readonly checks: readonly Check[];
}

function runSlot(plan: Plan, slot: Slot, session: Session, sink: Sink): Graded {
  return withProject(slot.scenario, slot.arm, (project) => {
    const { stream, problem } = session({ scenario: slot.scenario, arm: slot.arm, project });
    if (problem !== undefined) sink.progress(`  Claude Code said: ${problem}`);
    const transcript = parseTranscript(stream);
    const reason = reasonFor(plan, slot.arm, transcript);
    const checks =
      reason === undefined ? gradeRun(slot.scenario.grade, { projectDir: project.dir, transcript }) : [];
    return { transcript, reason, checks };
  });
}

type Measured = Pick<RunRecord, 'ended' | 'costUsd' | 'tokens' | 'turns' | 'durationMs'>;

const UNMEASURED: Measured = { ended: null, costUsd: null, tokens: null, turns: null, durationMs: null };

function measured(result: Transcript['result']): Measured {
  if (result === undefined) return UNMEASURED;
  const { subtype, costUsd, tokens, turns, durationMs } = result;
  return { ended: subtype, costUsd: costUsd ?? null, tokens, turns, durationMs };
}

function recordOf(plan: Plan, slot: Slot, { transcript, reason, checks }: Graded): RunRecord {
  return {
    schema: 1,
    mode: plan.mode,
    scenario: slot.scenario.id,
    arm: slot.arm,
    run: slot.run,
    counted: reason === undefined,
    reason: reason ?? null,
    checks,
    hooks: transcript.hooks.map(({ event, name, outcome, exitCode }) => ({ event, name, outcome, exitCode })),
    ...measured(transcript.result),
    model: transcript.model ?? null,
    claudeVersion: transcript.claudeVersion ?? null,
    commit: plan.commit,
  };
}

function safeLine(record: RunRecord, key: string | undefined): string {
  const line = JSON.stringify(record);
  const leak = leakIn(line, key);
  if (leak !== undefined) throw new Error(`A result holds a likely secret (${leak}), so it was not written.`);
  return line;
}

function describe({ scenario, arm, run, counted, reason, checks }: RunRecord): string {
  const passed = checks.filter(({ pass }) => pass).length;
  const outcome = counted
    ? `${String(passed)} of ${String(checks.length)} checks passed`
    : `not counted: ${String(reason)}`;
  return `${scenario}, ${arm} the kit, run ${String(run)}: ${outcome}`;
}

/** Runs every scenario in both arms, one run at a time, and starts no run that might pass the budget cap. */
export function runBenchmark(plan: Plan, session: Session, sink: Sink): Summary {
  const budget = createBudget(plan.limits);
  const planned = slots(plan);
  const records: RunRecord[] = [];
  for (const slot of planned) {
    if (!budget.canStart()) break;
    const graded = runSlot(plan, slot, session, sink);
    budget.charge(graded.transcript.result?.costUsd);
    const record = recordOf(plan, slot, graded);
    sink.result(safeLine(record, plan.key));
    sink.progress(describe(record));
    records.push(record);
  }
  const why = budget.isKnown()
    ? 'the next run could pass the budget cap'
    : 'the cost of the last run is unknown';
  return {
    planned: planned.length,
    records,
    spentUsd: budget.spentUsd(),
    stopped: records.length < planned.length ? why : undefined,
  };
}
