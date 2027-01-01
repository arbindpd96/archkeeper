import { configPath } from '../core/config.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { pendingSidecars, summarizePlan } from '../core/plan-summary.js';
import { REPORT_VERSION } from '../core/report-version.js';
import { escapeUnprintable } from '../core/text.js';
import { jsonLine } from './output.js';
import type { ApplyResult } from './apply.js';
import { offerSuperpowers } from './compose-install.js';
import { agentLines, agentNotes } from './init-agents.js';
import { composeSteps } from './init-compose.js';
import { guidedSteps } from './init-guided.js';
import { nextSteps, type TeamAdvice } from './init-report.js';
import { numberedSteps, SIDECAR_MEANING, sidecarLines, stepLines } from './plan-lines.js';
import { diffsOf } from './reporter.js';
import { lintSteps } from './init-lint.js';
import type { InitRun } from './init-run.js';
import type { Planned } from './run.js';
import { lacksPlugin, pluginFeatureSteps, pluginSteps } from './init-skills.js';
import { stopCheckSteps } from './init-stop-check.js';
import { install } from './install.js';
import { autoModeSteps } from './permission-warnings.js';
import { designSteps } from './tokens-table.js';
import { hookIgnoreSteps } from './hook-ignore-step.js';
import { settleAgreement, type StopAnswer } from './stop-agreement.js';
import { waitingAfter, waitingLines } from './update-conflicts.js';

// The steps after the usual ones: the first design token's, a new linter config's, that for an ESLint config that may
// report the hooks, the stop check's, auto mode's, then each chosen tool's install commands and warning.
function moreSteps(run: InitRun, planned: Planned): string[] {
  return [
    ...designSteps(run, planned),
    ...lintSteps(run.rootReal, planned),
    ...hookIgnoreSteps(run.rootReal, planned, run.brand),
    ...stopCheckSteps(planned, run.brand),
    ...autoModeSteps(run, planned),
    ...composeSteps(planned, run.session.catalog.compose),
  ];
}

// The plugin's steps in a run that changes nothing: when --skills asked for them, or this machine lacks the plugin, as
// a colleague's does who cloned the project.
function lonePluginSteps(run: InitRun, planned: Planned): string[] {
  if (run.flags.skills === undefined && !lacksPlugin(run, planned)) return [];
  const adding = pluginSteps(planned, run);
  if (adding.length === 0) return [];
  return [...adding, 'Restart Claude Code to load the plugin.', ...pluginFeatureSteps(planned, run.brand)];
}

// The commands and warning a run that changes nothing still prints: the plugin's, and those --with asked for in this
// run, since nothing records whether the user ran them (#39).
function chosenSteps(run: InitRun, planned: Planned): string[] {
  return [
    ...lonePluginSteps(run, planned),
    ...(run.flags.with === undefined ? [] : composeSteps(planned, run.session.catalog.compose)),
  ];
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

// The Next steps of an apply that changed something. A guided run ends with its own three lines, after the stop
// check's and the chosen tools', which plain init prints as well. The plugin comes first, so that one restart loads all.
function doneSteps(run: InitRun, planned: Planned): string[] {
  const guided = guidedSteps(run, planned);
  const adding = pluginSteps(planned, run);
  const more = moreSteps(run, planned);
  if (guided !== undefined) return [...adding, ...more, ...guided];
  const feature = pluginFeatureSteps(planned, run.brand);
  return [...adding, ...nextSteps([...planned.tree.keys()], [...feature, ...more], teamAdvice(run))];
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

/**
 * Prints the run as one JSON line for --json: the answers, the modules and those left out with why, a note for each
 * other agent it names, the detected stack, the plan, what applying did and the steps it printed: the Next steps,
 * or, when it changed nothing, only the commands `--skills` and `--with` asked for.
 */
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

/**
 * `--dry-run` (#27): the diffs {@link diffsOf} gives of the files the plan writes, then the plan, which `showPlan`
 * prints, so that a long diff never pushes it off the screen; nothing written.
 */
export function finishDryRun(run: InitRun, planned: Planned, showPlan: () => void): number {
  const { say } = run.asking.report;
  const { diffs, notShown } = diffsOf(run, planned.plan.writes);
  for (const line of diffs) say(line);
  if (diffs.length > 0) say();
  showPlan();
  for (const line of notShown) say(line);
  say();
  sayAgents(run, planned);
  say('Dry run: nothing was written.');
  printJson(run, planned, { applied: null, steps: [], exitCode: 0 });
  return 0;
}

function chosenHeading(run: InitRun, planned: Planned): string {
  const { skills, with: tools } = run.flags;
  if (skills === undefined && tools === undefined) {
    return 'The skills come from the plugin, and Claude Code does not have it on this machine yet:';
  }
  const onlyTools = skills === undefined && !lacksPlugin(run, planned);
  return onlyTools ? 'To add what --with chose:' : 'To add what you chose:';
}

// A run that changed nothing says so, and lists the sidecars still waiting for review and the conflicts an update left
// open, in update's words.
function sayUnchanged(run: InitRun, planned: Planned, sidecars: readonly string[]): void {
  const { say } = run.asking.report;
  const conflicts = { ...waitingAfter(planned, run.brand), sidecars: [] };
  const waiting = [
    ...(sidecars.length === 0
      ? []
      : [
          `Nothing to change, but sidecars still wait for review (${SIDECAR_MEANING}):`,
          ...sidecarLines(sidecars, run.brand),
        ]),
    ...waitingLines(conflicts, run.brand, 'Nothing to change, but'),
  ];
  if (waiting.length === 0) say('Nothing to change: the project already matches the plan.');
  for (const line of waiting) say(line);
}

function sayChosen(run: InitRun, planned: Planned, chosen: readonly string[]): void {
  const { say } = run.asking.report;
  if (chosen.length > 0) say(chosenHeading(run, planned));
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
  sayAgents(run, planned);
  const steps = printedSteps(run, planned, applied);
  if (applied.changed) {
    for (const line of stepLines(sidecars, steps, run.brand)) say(line);
  } else {
    sayUnchanged(run, planned, sidecars);
    sayChosen(run, planned, steps);
  }
  const exitCode = sidecars.length > 0 ? 2 : 0;
  printJson(run, planned, { applied, steps, exitCode });
  return exitCode;
}
