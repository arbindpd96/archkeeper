import { type Budget, createBudget, type Limits } from './budget.js';
import { gradeRun } from './grading.js';
import { endedAtLimit, invalidReason } from './hook-log.js';
import { withProject } from './project.js';
import { describeRun, recordOf, savedLine } from './record.js';
import { parseTranscript } from './transcript.js';
import type { Arm, Check, RunRecord, Scenario, Session, SessionEnd, Transcript } from './types.js';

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
  /** Whether it is too late to start two more runs and finish them. */
  readonly timeUp?: (() => boolean) | undefined;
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

interface Bench {
  readonly plan: Plan;
  readonly session: Session;
  readonly sink: Sink;
  readonly budget: Budget;
}

// One run of each arm, started only together, so a stop leaves the arms even. The arm that goes first alternates,
// since the second can read what the first put in the prompt cache and would always look cheaper.
function pairs({ scenarios, runs }: Plan): Slot[][] {
  return Array.from({ length: runs }, (_, index) => index + 1).flatMap((run) => {
    const arms: readonly Arm[] = run % 2 === 1 ? ['with', 'without'] : ['without', 'with'];
    return scenarios.map((scenario) => arms.map((arm) => ({ scenario, arm, run })));
  });
}

const hasFailed = ({ killed, exitCode }: SessionEnd): boolean =>
  killed !== undefined || (exitCode ?? 0) !== 0;

// The docs say a failed run exits non-zero but not whether reaching its own limit is one. Such a run has a whole
// stream that says so, and leaving it out would flatter the arm; a killed session never counts.
function failureReason(end: SessionEnd, transcript: Transcript): string | undefined {
  if (end.killed !== undefined) return `the session was killed: ${end.killed}`;
  if (!hasFailed(end) || endedAtLimit(transcript)) return undefined;
  return `Claude Code exited with code ${String(end.exitCode)}`;
}

function versionProblem({ claudeVersion }: Plan, transcript: Transcript): string | undefined {
  if (claudeVersion === undefined || claudeVersion === transcript.claudeVersion) return undefined;
  return `Claude Code is not the pinned version ${claudeVersion}`;
}

interface Grades {
  readonly reason: string | undefined;
  readonly checks: readonly Check[];
}

function grades(scenario: Scenario, projectDir: string, transcript: Transcript): Grades {
  try {
    return { reason: undefined, checks: gradeRun(scenario.grade, { projectDir, transcript }) };
  } catch (error) {
    return {
      reason: `the grader failed: ${error instanceof Error ? error.message : String(error)}`,
      checks: [],
    };
  }
}

// The line is saved before the project is removed, so nothing after a paid session can lose it.
function runSlot({ plan, session, sink, budget }: Bench, slot: Slot): RunRecord {
  const { scenario, arm } = slot;
  return withProject(scenario, arm, (project) => {
    const end = session({ scenario, arm, project });
    if (end.problem !== undefined) sink.progress(`  Claude Code said: ${end.problem}`);
    const transcript = parseTranscript(end.stream);
    const chargedUsd = budget.charge(transcript.result?.costUsd, hasFailed(end));
    const invalid =
      failureReason(end, transcript) ?? invalidReason(arm, transcript) ?? versionProblem(plan, transcript);
    const { reason, checks } =
      invalid === undefined ? grades(scenario, project.dir, transcript) : { reason: invalid, checks: [] };
    const { mode, commit } = plan;
    const record = recordOf({ mode, commit, ...slot, transcript, reason, checks, chargedUsd });
    const { line, leak } = savedLine(record, plan.key);
    sink.result(line);
    if (leak !== undefined) {
      throw new Error(`A result held a likely secret (${leak}), so only its numbers were saved. Stopped.`);
    }
    sink.progress(describeRun(record));
    return record;
  });
}

const TWO_PAIRS = 4;

// A fault of the setup, such as another version of Claude Code or hooks that do not start, spoils every run of an arm.
function neverCounts(records: readonly RunRecord[]): boolean {
  if (records.length < TWO_PAIRS) return false;
  const counted = records.filter((record) => record.counted);
  return new Set(counted.map(({ arm }) => arm)).size < 2;
}

function stopReason({ plan, budget }: Bench, records: readonly RunRecord[]): string | undefined {
  if (!budget.isKnown()) return 'the cost of the last run is unknown';
  if (!budget.canStart(2)) return 'a run of each arm could pass the budget cap';
  if (neverCounts(records)) return 'no run of one arm counts so far, so the others may not count either';
  return plan.timeUp?.() === true ? 'too little time is left for a run of each arm' : undefined;
}

/** Runs every scenario in both arms, one run at a time, and starts no pair that might pass the budget cap. */
export function runBenchmark(plan: Plan, session: Session, sink: Sink): Summary {
  const budget = createBudget(plan.limits);
  const bench = { plan, session, sink, budget };
  const planned = pairs(plan);
  const records: RunRecord[] = [];
  let stopped: string | undefined;
  for (const pair of planned) {
    stopped = stopReason(bench, records);
    if (stopped !== undefined) break;
    for (const slot of pair) {
      if (budget.canStart(1)) records.push(runSlot(bench, slot));
    }
  }
  const total = planned.flat().length;
  if (records.length < total) stopped ??= stopReason(bench, records);
  return { planned: total, records, spentUsd: budget.spentUsd(), stopped };
}
