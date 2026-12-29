import { configPath } from '../core/config.js';
import { pendingSidecars, summarizePlan } from '../core/plan-summary.js';
import { REPORT_VERSION } from '../core/report-version.js';
import { escapeUnprintable } from '../core/text.js';
import { jsonLine } from './output.js';
import type { ApplyResult } from './apply.js';
import { offerSuperpowers } from './compose-install.js';
import { agentLines, agentNotes } from './init-agents.js';
import { composeSteps } from './init-compose.js';
import { guidedSteps } from './init-guided.js';
import { nextSteps, numberedSteps, sayDiffs, sidecarLines, stepLines } from './init-report.js';
import { lintSteps } from './init-lint.js';
import type { InitRun, Planned } from './init-run.js';
import { pluginSteps } from './init-skills.js';
import { stopCheckSteps } from './init-stop-check.js';
import { install } from './install.js';
import { settleAgreement, type StopAnswer } from './stop-agreement.js';

// The steps after the usual ones: a new linter config's, the stop check's, the plugin's once it brings the skills, then
// each chosen tool's install commands and warning.
function moreSteps(run: InitRun, planned: Planned): string[] {
  return [
    ...lintSteps(run.rootReal, planned),
    ...stopCheckSteps(planned, run.brand),
    ...pluginSteps(planned, run.brand),
    ...composeSteps(planned, run.session.catalog.compose),
  ];
}

// The commands and warning --skills and --with asked for in this run, which a run that changes nothing still prints,
// since nothing records whether the user ran them (#39).
function chosenSteps(run: InitRun, planned: Planned): string[] {
  return [
    ...(run.flags.skills === undefined ? [] : pluginSteps(planned, run.brand)),
    ...(run.flags.with === undefined ? [] : composeSteps(planned, run.session.catalog.compose)),
  ];
}

// The Next steps of an apply that changed something. A guided run ends with its own three lines, after the stop
// check's and the chosen tools', which plain init prints as well.
function doneSteps(run: InitRun, planned: Planned): string[] {
  const guided = guidedSteps(run, planned);
  if (guided !== undefined) return [...moreSteps(run, planned), ...guided];
  return nextSteps([...planned.tree.keys()], moreSteps(run, planned));
}

// The steps the run printed: the Next steps of an apply that changed something, else what --skills and --with chose.
function printedSteps(run: InitRun, planned: Planned, applied: ApplyResult | null): string[] {
  if (applied === null) return [];
  return applied.changed ? doneSteps(run, planned) : chosenSteps(run, planned);
}

/**
 * Prints the run as one JSON line for --json: the answers, the modules and those left out with why, a note for each
 * other agent it names, the detected stack, the plan, what applying did and the steps it printed: the Next steps,
 * or, when it changed nothing, only the commands `--skills` and `--with` asked for.
 */
function printJson(run: InitRun, planned: Planned, applied: ApplyResult | null, exitCode: number): void {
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
    nextSteps: printedSteps(run, planned, applied),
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

/** `--dry-run` (#27): a unified diff of every file the plan writes, the config included, and nothing written. */
export function finishDryRun(run: InitRun, planned: Planned): number {
  const { say } = run.asking.report;
  sayDiffs(run.asking.report, run.rootReal, planned.plan.writes);
  say();
  sayAgents(run, planned);
  say('Dry run: nothing was written.');
  printJson(run, planned, null, 0);
  return 0;
}

// A run that changed nothing says so, lists the sidecars still waiting for review, and prints what --with chose.
function sayUnchanged(run: InitRun, planned: Planned, sidecars: readonly string[]): void {
  const { say } = run.asking.report;
  if (sidecars.length > 0) {
    say('Nothing to change, but sidecars still wait for review:');
    for (const line of sidecarLines(sidecars, run.brand)) say(line);
  } else {
    say('Nothing to change: the project already matches the plan.');
  }
  const chosen = chosenSteps(run, planned);
  if (chosen.length === 0) return;
  say(run.flags.skills === undefined ? 'To add what --with chose:' : 'To add what you chose:');
  for (const line of numberedSteps(chosen)) say(line);
}

/**
 * Applies the plan init showed through `install`, which refuses it when a file, the lock or the config changed
 * since (#27), offers to install Superpowers where the run chose it, then reports: exit 2 while any sidecar waits for
 * review, from this run or an earlier one, whatever became of that install.
 */
export async function applyPlanned(
  run: InitRun,
  plannedBefore: Planned,
  answer: StopAnswer,
): Promise<number> {
  const { say, warn } = run.asking.report;
  const options = { kit: run.kit, modules: plannedBefore.modules, brand: run.brand };
  const { applied } = install(run.rootReal, plannedBefore.tree, options, plannedBefore.plan);
  const off = settleAgreement(run, answer.agreement, answer.yes);
  for (const warning of applied.warnings) warn(warning);
  const sidecars = pendingSidecars(plannedBefore.plan, run.brand);
  say();
  if (applied.changed) {
    const backup = applied.backup === undefined ? '' : ` A backup of what changed is in ${applied.backup}.`;
    say(escapeUnprintable(`Done.${backup}`));
  }
  const superpowers = await offerSuperpowers(run, plannedBefore, applied.changed);
  const planned: Planned = { ...plannedBefore, stopCheckOff: off, superpowers };
  if (applied.changed) {
    say();
    sayAgents(run, planned);
    for (const line of stepLines(sidecars, doneSteps(run, planned), run.brand)) say(line);
  } else {
    sayAgents(run, planned);
    sayUnchanged(run, planned, sidecars);
  }
  const exitCode = sidecars.length > 0 ? 2 : 0;
  printJson(run, planned, applied, exitCode);
  return exitCode;
}
