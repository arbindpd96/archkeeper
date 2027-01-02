import { randomUUID } from 'node:crypto';
import { ACCOUNT_LIMIT } from './account-limit.js';
import { type Budget, createBudget, type Limits } from './budget.js';
import { type ConversationFile, conversationKeeper, type Keeper } from './conversation.js';
import type { Credential } from './credential.js';
import { GraderFault, gradeRun } from './grading.js';
import { pairsOf, type Slot } from './order.js';
import { withProject } from './project.js';
import { describeRun, publicRecord, recordOf } from './record.js';
import { factsOf } from './run-facts.js';
import { holdRun, requestsOf } from './steps.js';
import type { Check, Project, PublishedKit, RunRecord, Scenario, Session, Transcript } from './types.js';

/** What a benchmark runs, and its limits. */
export interface Plan {
  readonly mode: RunRecord['mode'];
  readonly scenarios: readonly Scenario[];
  readonly runs: number;
  readonly limits: Limits;
  readonly commit: string;
  /** The published version under test; without it, the kit built from `commit`. */
  readonly kit?: PublishedKit | undefined;
  /** The pinned Claude Code version; a run on any other does not count. */
  readonly claudeVersion?: string | undefined;
  /** What pays. Each line says which kind, and none may hold its value. */
  readonly credential?: Credential | undefined;
  /** Whether it is too late to start this many more sessions and finish them. */
  readonly timeUp?: ((sessions: number) => boolean) | undefined;
}

/** Where the harness writes: one JSON line per run, and what a person reads. */
export interface Sink {
  readonly result: (line: string) => void;
  readonly progress: (text: string) => void;
  /** Without it, no conversation is kept. */
  readonly conversations?: ConversationFile | undefined;
}

/** What a benchmark did. `stopped` says why it ended early, if it did. */
export interface Summary {
  readonly planned: number;
  readonly records: readonly RunRecord[];
  readonly spentUsd: number;
  readonly stopped: string | undefined;
}

interface Bench {
  readonly plan: Plan;
  readonly start: string;
  readonly session: Session;
  readonly sink: Sink;
  readonly budget: Budget;
  readonly keep: Keeper;
}

interface Grades {
  readonly reason: string | undefined;
  readonly checks: readonly Check[];
}

const ERROR_CODE = /^[A-Z][A-Z_]{1,40}$/;

// The log is public, and the message of any other error can quote what Claude wrote.
function faultText(error: unknown): string {
  if (error instanceof GraderFault) return error.message;
  if (!(error instanceof Error)) return 'an unknown error';
  return 'code' in error && typeof error.code === 'string' && ERROR_CODE.test(error.code)
    ? error.code
    : error.name;
}

function grades(scenario: Scenario, projectDir: string, transcript: Transcript): Grades {
  try {
    return { reason: undefined, checks: gradeRun(scenario.grade, { projectDir, transcript }) };
  } catch (error) {
    return { reason: `the grader failed: ${faultText(error)}`, checks: [] };
  }
}

const aboutPlan = ({ mode, commit, runs, credential, kit }: Plan) => ({
  mode,
  commit,
  plannedRuns: runs,
  paidBy: credential?.paidBy ?? null,
  kit: kit?.version ?? null,
  kitIntegrity: kit?.integrity ?? null,
});

// The line is saved before the project is removed, so nothing after a paid session can lose it.
function runSlot({ plan, start, session, sink, budget, keep }: Bench, slot: Slot<Scenario>): RunRecord {
  const { scenario, arm } = slot;
  const { credential, claudeVersion, limits, kit } = plan;
  const holding = { session, perRunUsd: limits.perRunUsd, claudeVersion, progress: sink.progress };
  const hold = (project: Project): RunRecord => {
    const held = holdRun(holding, scenario, arm, project);
    const chargedUsd = budget.charge(held.transcript.result?.costUsd, held.failed);
    const { reason, checks } =
      held.reason === undefined
        ? grades(scenario, project.dir, held.transcript)
        : { reason: held.reason, checks: [] };
    const date = new Date().toISOString().slice(0, 10);
    const record = recordOf({ ...aboutPlan(plan), date, start, ...slot, held, reason, checks, chargedUsd });
    const { saved, leak } = publicRecord(record, credential);
    sink.result(JSON.stringify(saved));
    keep.hold(saved, held.sessions, project);
    if (leak !== undefined) {
      throw new Error(`A result held a likely secret (${leak}), so only its numbers were saved. Stopped.`);
    }
    sink.progress(describeRun(record));
    sink.progress(`  ${factsOf(record)}`);
    return record;
  };
  return withProject(scenario, arm, hold, kit);
}

const TWO_PAIRS = 4;

// A fault of the setup, such as another version of Claude Code or hooks that do not start, spoils every run of an arm.
function neverCounts(records: readonly RunRecord[]): boolean {
  if (records.length < TWO_PAIRS) return false;
  const counted = records.filter((record) => record.counted);
  return new Set(counted.map(({ arm }) => arm)).size < 2;
}

const isLimited = (records: readonly RunRecord[]): boolean => records.at(-1)?.ended === ACCOUNT_LIMIT;

const sessionsIn = (pair: readonly Slot<Scenario>[]): number =>
  pair.reduce((sum, { scenario }) => sum + requestsOf(scenario).length, 0);

function stopReason(
  { plan, budget }: Bench,
  records: readonly RunRecord[],
  next: readonly Slot<Scenario>[],
): string | undefined {
  if (isLimited(records)) return "the account's limit was reached, which counts against neither arm";
  if (!budget.isKnown()) return 'the cost of the last run is unknown';
  if (!budget.canStart(2)) return 'a run of each arm could pass the budget cap';
  if (neverCounts(records)) return 'no run of one arm counts so far, so the others may not count either';
  return plan.timeUp?.(sessionsIn(next)) === true
    ? 'too little time is left for a run of each arm'
    : undefined;
}

/** Runs every scenario in both arms, one run at a time, and starts no pair that might pass the budget cap. */
export function runBenchmark(plan: Plan, session: Session, sink: Sink): Summary {
  const budget = createBudget(plan.limits);
  const keep = conversationKeeper(sink.conversations, plan.credential, sink.progress);
  const bench = { plan, start: randomUUID(), session, sink, budget, keep };
  const planned = pairsOf(plan.scenarios, plan.runs);
  const records: RunRecord[] = [];
  let stopped: string | undefined;
  for (const pair of planned) {
    stopped = stopReason(bench, records, pair);
    if (stopped !== undefined) break;
    for (const slot of pair) {
      if (budget.canStart(1) && !isLimited(records)) records.push(runSlot(bench, slot));
    }
    keep.release();
  }
  const total = planned.flat().length;
  if (records.length < total || isLimited(records)) stopped ??= stopReason(bench, records, []);
  return { planned: total, records, spentUsd: budget.spentUsd(), stopped };
}
