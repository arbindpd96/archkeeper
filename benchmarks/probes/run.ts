import { ACCOUNT_LIMIT } from '../harness/account-limit.js';
import { createBudget, type Limits } from '../harness/budget.js';
import { claudeSession } from '../harness/claude.js';
import type { Credential } from '../harness/credential.js';
import { gradeRun } from '../harness/grading.js';
import { leakIn } from '../harness/leaks.js';
import { withProject } from '../harness/project.js';
import type { Sink } from '../harness/runs.js';
import { type HeldRun, holdRun } from '../harness/steps.js';
import type { Check, Scenario, Session } from '../harness/types.js';
import { hookInput, STEPS, writeSettings } from './tool-output/probe.js';

const TRIES = 3;

/** What the sessions of a probe share. */
export interface ProbePlan {
  readonly limits: Limits;
  readonly credential: Credential;
  readonly model: string;
  readonly claudeVersion: string;
  readonly commit: string;
}

interface Answer {
  readonly held: HeldRun;
  readonly checks: readonly Check[];
  readonly hook: object | null;
}

function ask({ credential, model, claudeVersion, limits }: ProbePlan, step: Scenario, sink: Sink): Answer {
  return withProject(step, 'without', (project) => {
    const command = ['claude', '--settings', writeSettings(project)] as const;
    const session: Session = claudeSession({ credential, model, command });
    const holding = { session, perRunUsd: limits.perRunUsd, claudeVersion, progress: sink.progress };
    const held = holdRun(holding, step, 'without', project);
    const input = { projectDir: project.dir, transcript: held.transcript };
    const checks = held.reason === undefined ? gradeRun(step.grade, input) : [];
    return { held, checks, hook: hookInput(project.dir) };
  });
}

function lineOf(plan: ProbePlan, step: Scenario, run: number, { held, checks, hook }: Answer): string {
  const { transcript, reason, ended } = held;
  // No results line has this mode, so a verdict refuses a file with any of these.
  const about = { mode: 'probe', date: new Date().toISOString().slice(0, 10), probe: step.id, run };
  const { model = null, claudeVersion = null, madeUp } = transcript;
  const paid = { paidBy: plan.credential.paidBy, costUsd: transcript.result?.costUsd ?? null };
  const from = { model, claudeVersion, madeUp, commit: plan.commit };
  return JSON.stringify({ ...about, reason: reason ?? null, ended, checks, hook, ...paid, ...from });
}

function describe(step: Scenario, run: number, { held, checks }: Answer): string {
  const failed = checks.filter(({ pass }) => !pass).map(({ name }) => `not so: ${name}`);
  const outcome = held.reason ?? (failed.length === 0 ? 'as we expected' : failed.join('; '));
  return `${step.id}, try ${String(run)}: ${outcome}`;
}

/**
 * Asks Claude Code itself how it behaves, before the kit relies on something that was only read about.
 * Returns whether every try came out as expected. No verdict ever reads the lines.
 */
export function runProbes(plan: ProbePlan, sink: Sink): boolean {
  const budget = createBudget(plan.limits);
  const tries = STEPS.flatMap((step) =>
    Array.from({ length: TRIES }, (_, index) => ({ step, run: index + 1 })),
  );
  let expected = 0;
  for (const { step, run } of tries) {
    if (!budget.canStart(1)) {
      sink.progress('Stopped early: one more try could pass the budget cap, or the last one named no cost.');
      break;
    }
    const answer = ask(plan, step, sink);
    budget.charge(answer.held.transcript.result?.costUsd, answer.held.failed);
    const line = lineOf(plan, step, run, answer);
    const leak = leakIn(line, plan.credential.value, plan.credential.called);
    if (leak !== undefined) throw new Error(`An answer held a likely secret (${leak}), so it was not saved.`);
    sink.result(line);
    sink.progress(describe(step, run, answer));
    if (answer.held.ended === ACCOUNT_LIMIT) break;
    if (answer.checks.length > 0 && answer.checks.every(({ pass }) => pass)) expected += 1;
  }
  sink.progress(`${String(expected)} of ${String(tries.length)} tries came out as expected.`);
  return expected === tries.length;
}
