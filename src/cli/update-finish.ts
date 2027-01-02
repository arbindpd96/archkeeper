import { npxLine } from '../core/command-words.js';
import { escapeUnprintable } from '../core/text.js';
import { commandLines } from './command-lines.js';
import { doneLine, RESTART_STEP } from './plan-lines.js';
import { countOf } from './plan-rows.js';
import { sayDiffs } from './reporter.js';
import type { ApplyResult } from './apply.js';
import { install } from './install.js';
import { staysOffLines } from './module-news.js';
import { autoModeSteps } from './permission-warnings.js';
import { isReject, updateStepLines, type Waiting, waitingAfter, waitingLines } from './update-conflicts.js';
import { settleAgreement, type StopAnswer } from './stop-agreement.js';
import { fold, page } from './look/lines.js';
import type { Theme } from './look/theme.js';
import { screenFor } from './screen.js';
import { sharedSteps } from './shared-steps.js';
import { updatedPage } from './updated-screen.js';
import { printUpdateJson } from './update-report.js';
import type { UpdatePlanned, UpdateRun } from './update-run.js';

function waits({ sidecars, conflicts }: Waiting): boolean {
  return sidecars.length + conflicts.length > 0;
}

// The last lines of a run that wrote nothing, after an empty one; a screen gets `shown` instead where that is given.
function tell(run: UpdateRun, lines: readonly string[], shown?: string): void {
  const theme = screenFor(run.session);
  if (theme === undefined) {
    for (const line of ['', ...lines]) run.asking.report.say(line);
    return;
  }
  const folded =
    shown === undefined
      ? lines.filter((line) => line !== '').flatMap((line) => fold(theme, line.trim()))
      : commandLines(theme, shown);
  run.session.context.output.stdout(`\n${page(folded)}`);
}

/**
 * Ends an `update --check`, which writes nothing.
 * It exits with 1 when applying the plan would write anything, else 2 while a sidecar or conflict waits, else 0.
 */
export function finishCheck(run: UpdateRun, planned: UpdatePlanned): number {
  const waiting = waitingAfter(planned, run.brand);
  if (run.flags.dryRun === true) sayDiffs(run, planned.plan.writes);
  const changes = planned.written.length;
  const exitCode = changes > 0 ? 1 : waits(waiting) ? 2 : 0;
  const would = `Check: update would change ${String(changes)} ${changes === 1 ? 'path' : 'paths'}.`;
  if (exitCode === 1) {
    const see = `To see them, run ${npxLine('update', '--dry-run')}`;
    tell(run, [would], `An update would change ${countOf(changes)}. ${see}`);
  } else {
    const nothing = 'Check: nothing to change';
    tell(run, exitCode === 2 ? waitingLines(waiting, run.brand, `${nothing}, but`) : [`${nothing}.`]);
  }
  printUpdateJson(run, planned, null, { exitCode, nextSteps: [] });
  return exitCode;
}

/** Ends a `--restore <path>` with nothing to put back: it says why and writes nothing, not even the lock. */
export function finishNoRestore(run: UpdateRun, planned: UpdatePlanned): number {
  const restore = run.flags.restore ?? '';
  const reasons = planned.plan.ops.filter((op) => op.path === restore).map((op) => op.reason);
  const why = [...new Set(reasons)].join('; ') || 'the kit writes nothing there that is missing';
  const line = escapeUnprintable(`Nothing to restore in ${restore}: ${why}.`);
  tell(run, [line], line.replace(': the kit ', `: ${run.brand.displayName} `));
  printUpdateJson(run, planned, null, { exitCode: 0, nextSteps: [] });
  return 0;
}

/** Ends a `--dry-run` with the diffs of the files the plan writes, and nothing written. */
export function finishUpdateDryRun(run: UpdateRun, planned: UpdatePlanned): number {
  sayDiffs(run, planned.plan.writes);
  tell(run, ['Dry run: nothing was written.', ...staysOffLines(run, planned)]);
  printUpdateJson(run, planned, null, { exitCode: 0, nextSteps: [] });
  return 0;
}

// Claude Code loads instructions, settings and hooks when it starts; sidecars, `.rej` files and the kit's own state
// it never loads.
function updateSteps(run: UpdateRun, planned: UpdatePlanned, waiting: Waiting): string[] {
  const beside = new Set([...waiting.sidecars, ...waiting.conflicts.filter(isReject)]);
  const loaded = planned.written.some(
    (path) => !path.startsWith(`${run.brand.stateDir}/`) && !beside.has(path),
  );
  return [
    ...(loaded ? [RESTART_STEP] : []),
    ...sharedSteps(run, planned, true),
    ...(run.flags.restore === undefined ? autoModeSteps(run, planned) : []),
  ];
}

function sayDone(run: UpdateRun, applied: ApplyResult, waiting: Waiting, steps: readonly string[]): void {
  const { say } = run.asking.report;
  say(doneLine(applied));
  if (!waits(waiting) && steps.length === 0) return;
  say();
  for (const line of updateStepLines(waiting, steps, run.brand)) say(line);
}

interface Ended {
  readonly applied: ApplyResult;
  readonly waiting: Waiting;
  readonly steps: readonly string[];
  readonly staysOff: readonly string[];
}

function sayEnd(run: UpdateRun, { applied, waiting, steps, staysOff }: Ended): void {
  const { say } = run.asking.report;
  say();
  if (applied.changed) {
    sayDone(run, applied, waiting, steps);
  } else if (waits(waiting)) {
    for (const line of waitingLines(waiting, run.brand, 'Nothing to change, but')) say(line);
  } else {
    say('Nothing to change: the project already matches the kit.');
  }
  for (const line of staysOff) say(line);
}

function showEnd(run: UpdateRun, theme: Theme, { applied, waiting, steps, staysOff }: Ended): void {
  const facts = {
    changed: applied.changed,
    backup: applied.backup,
    waiting,
    steps: applied.changed ? steps : [],
    staysOff,
    choice: run.choice,
    noGit: run.session.context.gitState(run.rootReal) === 'not-a-repo',
  };
  run.session.context.output.stdout(updatedPage(theme, facts, run.brand));
}

/**
 * Applies the plan update showed, then reports; refused when a file, the lock or the config changed since.
 * It exits with 2 while any conflict or sidecar waits, else 0.
 */
export function applyUpdate(run: UpdateRun, plannedBefore: UpdatePlanned, answer: StopAnswer): number {
  const { warn } = run.asking.report;
  const options = { kit: run.kit, modules: plannedBefore.modules, brand: run.brand };
  const { applied } = install(run.rootReal, plannedBefore.tree, options, plannedBefore.plan);
  const off = settleAgreement(run, answer.agreement, answer.yes);
  const planned: UpdatePlanned = { ...plannedBefore, stopCheckOff: off };
  for (const warning of applied.warnings) warn(warning);
  const waiting = waitingAfter(planned, run.brand);
  const steps = updateSteps(run, planned, waiting);
  const ended = { applied, waiting, steps, staysOff: staysOffLines(run, planned) };
  const theme = screenFor(run.session);
  if (theme === undefined) sayEnd(run, ended);
  else showEnd(run, theme, ended);
  const exitCode = waits(waiting) ? 2 : 0;
  printUpdateJson(run, planned, applied, { exitCode, nextSteps: applied.changed ? steps : [] });
  return exitCode;
}
