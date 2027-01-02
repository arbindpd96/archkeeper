import { configPath } from '../core/config.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { pendingSidecars, summarizePlan } from '../core/plan-summary.js';
import { REPORT_VERSION } from '../core/report-version.js';
import { jsonLine } from './output.js';
import type { ApplyResult } from './apply.js';
import { offerSuperpowers } from './compose-install.js';
import { agentLines, agentNotes } from './init-agents.js';
import { composeSteps } from './init-compose.js';
import { guidedSteps } from './init-guided.js';
import type { GitState } from './git-state.js';
import { IGNORED_STEP, nextSteps, type TeamAdvice } from './init-report.js';
import { fold, toned } from './look/lines.js';
import { showReady, writeInPerson } from './setup-ready.js';
import { doneLine, numberedSteps, SIDECAR_MEANING, sidecarLines, stepLines } from './plan-lines.js';
import { diffsOf } from './reporter.js';
import type { InitRun } from './init-run.js';
import type { Planned } from './run.js';
import { install } from './install.js';
import { autoModeSteps } from './permission-warnings.js';
import { sharedSteps } from './shared-steps.js';
import { settleAgreement, type StopAnswer } from './stop-agreement.js';
import { waitingAfter, waitingLines } from './update-conflicts.js';

function moreSteps(run: InitRun, planned: Planned): string[] {
  return [...sharedSteps(run, planned), ...autoModeSteps(run, planned)];
}

// Printed also by a run that changes nothing, since nothing records whether the user ran these commands.
function chosenSteps(run: InitRun, planned: Planned): string[] {
  return run.flags.with === undefined ? [] : composeSteps(planned, run.session.catalog.compose);
}

// A commit without .claude/ gives a team no settings, hooks or skills. A person who left it out by a list of their own
// wants it so, and gets no advice.
function teamAdvice({ session, rootReal }: InitRun): TeamAdvice {
  const state = session.context.gitState(rootReal);
  if (state !== 'dirty' && state !== 'clean') return 'none';
  const owner = session.context.ignoredBy(rootReal, SETTINGS_FILE);
  if (owner !== undefined) return owner === 'project' ? 'ignored' : 'none';
  return state === 'dirty' ? 'commit' : 'none';
}

function doneSteps(run: InitRun, planned: Planned): string[] {
  const guided = guidedSteps(run, planned);
  const more = [...moreSteps(run, planned), ...composeSteps(planned, run.session.catalog.compose)];
  if (guided !== undefined) return [...more, ...guided];
  return nextSteps([...planned.tree.keys()], more, teamAdvice(run));
}

// The steps the run printed: the Next steps of an apply that changed something, else what the run chose.
function printedSteps(run: InitRun, planned: Planned, applied: ApplyResult): string[] {
  return applied.changed ? doneSteps(run, planned) : chosenSteps(run, planned);
}

/** What applying did, null for a dry run, with the steps it printed and the exit code. */
interface Ending {
  readonly applied: ApplyResult | null;
  readonly steps: readonly string[];
  readonly exitCode: number;
}

function printJson(run: InitRun, planned: Planned, { applied, steps, exitCode }: Ending): void {
  if (!run.json) return;
  const value = {
    reportVersion: REPORT_VERSION,
    command: 'init',
    root: run.root,
    dryRun: run.flags.dryRun === true,
    preset: planned.next.config.preset,
    stack: planned.stack,
    modules: planned.modules,
    dropped: planned.dropped,
    compose: planned.next.config.compose,
    superpowers: planned.superpowers ?? null,
    agents: agentNotes(run, planned),
    detected: planned.profile,
    plan: summarizePlan(planned.plan),
    config: { path: configPath(run.brand), changed: planned.next.changed },
    sidecars: pendingSidecars(planned.plan, run.brand),
    applied,
    nextSteps: steps,
    exitCode,
  };
  run.session.context.output.stdout(jsonLine(value));
}

// What each other agent named in this run reads and gets, with a blank line after; nothing without one.
function sayAgents(run: InitRun, planned: Planned): void {
  const lines = agentLines(run, planned);
  for (const line of lines) run.asking.report.say(line);
  if (lines.length > 0) run.asking.report.say();
}

/** Ends a `--dry-run`: the diffs first, then the plan, so that a long diff never pushes it off the screen. */
export function finishDryRun(run: InitRun, planned: Planned, showPlan: () => void): number {
  const { say, show, theme } = run.asking.report;
  const { diffs, notShown } = diffsOf(run, planned.plan.writes);
  for (const line of diffs) say(line);
  if (diffs.length > 0) say();
  showPlan();
  for (const line of notShown) say(line);
  say();
  sayAgents(run, planned);
  if (run.inPerson) show(fold(theme, 'You only looked. Nothing was written.'));
  else say('Dry run: nothing was written.');
  printJson(run, planned, { applied: null, steps: [], exitCode: 0 });
  return 0;
}

function stillWaiting(run: InitRun, planned: Planned): string[] {
  const sidecars = pendingSidecars(planned.plan, run.brand);
  const conflicts = { ...waitingAfter(planned, run.brand), sidecars: [] };
  return [
    ...(sidecars.length === 0
      ? []
      : [
          `Nothing to change, but sidecars still wait for review (${SIDECAR_MEANING}):`,
          ...sidecarLines(sidecars, run.brand),
        ]),
    ...waitingLines(conflicts, run.brand, 'Nothing to change, but'),
  ];
}

/** Tells a person that there is nothing to write, before anything else is asked; silent while something waits. */
export function sayInPlace(run: InitRun, planned: Planned): void {
  const { theme, show } = run.asking.report;
  if (stillWaiting(run, planned).length > 0) return;
  show(fold(theme, toned('done', 'Everything is in place already. Nothing was written.')));
}

function sayUnchanged(run: InitRun, planned: Planned): void {
  const { say } = run.asking.report;
  const waiting = stillWaiting(run, planned);
  if (waiting.length === 0 && !run.inPerson) say('Nothing to change: the project already matches the plan.');
  for (const line of waiting) say(line);
}

function sayChosen(run: InitRun, chosen: readonly string[]): void {
  const { say } = run.asking.report;
  if (chosen.length > 0) say('To add what --with chose:');
  for (const line of numberedSteps(chosen)) say(line);
}

async function written(run: InitRun, planned: Planned, waiting: number): Promise<ApplyResult> {
  const options = { kit: run.kit, modules: planned.modules, brand: run.brand };
  const apply = (onWrite?: (file: string) => void): ApplyResult => {
    const heard = onWrite === undefined ? options : { ...options, onWrite };
    return install(run.rootReal, planned.tree, heard, planned.plan).applied;
  };
  return run.inPerson && planned.written.length > 0 ? writeInPerson(run, planned, waiting, apply) : apply();
}

// Where the backup is matters to somebody whose own file changed; a new file has none.
function backupLines({ plan }: Planned, { backup }: ApplyResult): string[] {
  const hadOne = [...plan.writes.keys()].some((file) => typeof plan.expected.get(file) === 'string');
  return backup === undefined || !hadOne ? [] : [`A backup of what changed is in ${backup}.`];
}

function sayDone(run: InitRun, planned: Planned, applied: ApplyResult, before: GitState): void {
  const sidecars = pendingSidecars(planned.plan, run.brand);
  if (!run.inPerson) {
    for (const line of stepLines(sidecars, doneSteps(run, planned), run.brand)) run.asking.report.say(line);
    return;
  }
  const ignored = teamAdvice(run) === 'ignored' ? [IGNORED_STEP] : [];
  const more = [...ignored, ...moreSteps(run, planned), ...backupLines(planned, applied)];
  showReady(run, planned, { before, sidecars, more });
}

/**
 * Applies the plan init showed, offers to install Superpowers, then reports; refused when a file changed since.
 * `before` is what git said before anything was written. It exits with 2 while any sidecar waits for review, from this
 * run or an earlier one.
 */
export async function applyPlanned(
  run: InitRun,
  plannedBefore: Planned,
  answer: StopAnswer,
  before: GitState,
): Promise<number> {
  const { say, warn } = run.asking.report;
  const sidecars = pendingSidecars(plannedBefore.plan, run.brand);
  const applied = await written(run, plannedBefore, sidecars.length);
  const off = settleAgreement(run, answer.agreement, answer.yes);
  for (const warning of applied.warnings) warn(warning);
  say();
  if (applied.changed && !run.inPerson) say(doneLine(applied));
  const superpowers = await offerSuperpowers(run, plannedBefore, applied.changed);
  const planned: Planned = { ...plannedBefore, stopCheckOff: off, superpowers };
  sayAgents(run, planned);
  const steps = printedSteps(run, planned, applied);
  if (applied.changed) {
    sayDone(run, planned, applied, before);
  } else {
    sayUnchanged(run, planned);
    sayChosen(run, steps);
  }
  const exitCode = sidecars.length > 0 ? 2 : 0;
  printJson(run, planned, { applied, steps, exitCode });
  return exitCode;
}
