import { removedCopies } from '../core/skill-delivery.js';
import { escapeUnprintable } from '../core/text.js';
import { RESTART_STEP } from './plan-lines.js';
import { sayDiffs } from './reporter.js';
import type { ApplyResult } from './apply.js';
import { lintSteps } from './init-lint.js';
import { pluginSteps } from './init-skills.js';
import { stopCheckSteps } from './init-stop-check.js';
import { install } from './install.js';
import { staysOffLines } from './module-news.js';
import { autoModeSteps } from './permission-warnings.js';
import { isReject, updateStepLines, type Waiting, waitingAfter, waitingLines } from './update-conflicts.js';
import { settleAgreement, type StopAnswer } from './stop-agreement.js';
import { designSteps } from './tokens-table.js';
import { hookIgnoreSteps } from './hook-ignore-step.js';
import { printUpdateJson } from './update-report.js';
import type { UpdatePlanned, UpdateRun } from './update-run.js';

function waits({ sidecars, conflicts }: Waiting): boolean {
  return sidecars.length + conflicts.length > 0;
}

/**
 * `--check` (#40): writes nothing, and exits 1 when applying the plan would write anything (files, sidecars, moves,
 * the config, the lock or blobs), else 2 while a sidecar or a conflict waits, else 0; with `--dry-run`, after the
 * diff.
 */
export function finishCheck(run: UpdateRun, planned: UpdatePlanned): number {
  const { say } = run.asking.report;
  const waiting = waitingAfter(planned, run.brand);
  if (run.flags.dryRun === true) sayDiffs(run, planned.plan.writes);
  const changes = planned.written.length;
  const exitCode = changes > 0 ? 1 : waits(waiting) ? 2 : 0;
  say();
  if (exitCode === 1) {
    say(`Check: update would change ${String(changes)} ${changes === 1 ? 'path' : 'paths'}.`);
  }
  if (exitCode === 2) {
    for (const line of waitingLines(waiting, run.brand, 'Check: nothing to change, but')) say(line);
  }
  if (exitCode === 0) say('Check: nothing to change.');
  printUpdateJson(run, planned, null, { exitCode, nextSteps: [] });
  return exitCode;
}

/**
 * `--restore <path>` with nothing to put back (#40): every block, entry or file the kit writes there is present, so
 * it says why, writes nothing, the lock included, and exits 0.
 */
export function finishNoRestore(run: UpdateRun, planned: UpdatePlanned): number {
  const restore = run.flags.restore ?? '';
  const reasons = planned.plan.ops.filter((op) => op.path === restore).map((op) => op.reason);
  const why = [...new Set(reasons)].join('; ') || 'the kit writes nothing there that is missing';
  run.asking.report.say();
  run.asking.report.say(escapeUnprintable(`Nothing to restore in ${restore}: ${why}.`));
  printUpdateJson(run, planned, null, { exitCode: 0, nextSteps: [] });
  return 0;
}

/** `--dry-run` (#40): the diffs {@link sayDiffs} prints of the files the plan writes, and nothing written. */
export function finishUpdateDryRun(run: UpdateRun, planned: UpdatePlanned): number {
  sayDiffs(run, planned.plan.writes);
  run.asking.report.say();
  run.asking.report.say('Dry run: nothing was written.');
  for (const line of staysOffLines(run, planned)) run.asking.report.say(line);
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
  const moved = removedCopies(planned.plan.ops, planned.next.config.skills).length > 0;
  return [
    ...(moved ? pluginSteps(planned, run) : []),
    ...(loaded ? [RESTART_STEP] : []),
    ...designSteps(run, planned),
    ...lintSteps(run.rootReal, planned),
    ...hookIgnoreSteps(run.rootReal, planned, run.brand),
    ...stopCheckSteps(planned, run.brand, true),
    ...(run.flags.restore === undefined ? autoModeSteps(run, planned) : []),
  ];
}

function sayDone(run: UpdateRun, applied: ApplyResult, waiting: Waiting, steps: readonly string[]): void {
  const { say } = run.asking.report;
  const backup = applied.backup === undefined ? '' : ` A backup of what changed is in ${applied.backup}.`;
  say(escapeUnprintable(`Done.${backup}`));
  if (!waits(waiting) && steps.length === 0) return;
  say();
  for (const line of updateStepLines(waiting, steps, run.brand)) say(line);
}

/**
 * Applies the plan update showed through `install`, which refuses it when a file, the lock or the config changed
 * since, then reports where the backup is, the conflicts to resolve and the sidecars to review, and the Next steps:
 * the plugin's once the skills come from it, restart Claude Code when it changed what Claude Code loads, the first
 * design token's, a new linter config's, then the stop check's. Exit 2 while any conflict or sidecar waits, else 0.
 */
export function applyUpdate(run: UpdateRun, plannedBefore: UpdatePlanned, answer: StopAnswer): number {
  const { say, warn } = run.asking.report;
  const options = { kit: run.kit, modules: plannedBefore.modules, brand: run.brand };
  const { applied } = install(run.rootReal, plannedBefore.tree, options, plannedBefore.plan);
  const off = settleAgreement(run, answer.agreement, answer.yes);
  const planned: UpdatePlanned = { ...plannedBefore, stopCheckOff: off };
  for (const warning of applied.warnings) warn(warning);
  const waiting = waitingAfter(planned, run.brand);
  const steps = updateSteps(run, planned, waiting);
  say();
  if (applied.changed) {
    sayDone(run, applied, waiting, steps);
  } else if (waits(waiting)) {
    for (const line of waitingLines(waiting, run.brand, 'Nothing to change, but')) say(line);
  } else {
    say('Nothing to change: the project already matches the kit.');
  }
  for (const line of staysOffLines(run, planned)) say(line);
  const exitCode = waits(waiting) ? 2 : 0;
  printUpdateJson(run, planned, applied, { exitCode, nextSteps: applied.changed ? steps : [] });
  return exitCode;
}
