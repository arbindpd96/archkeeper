import { pendingSidecars } from '../core/plan-summary.js';
import { escapeUnprintable } from '../core/text.js';
import { unifiedDiff } from '../core/unified-diff.js';
import { diffLines, RESTART_STEP, sidecarLines, stepLines } from './init-report.js';
import { textAt } from './init-run.js';
import type { ApplyResult } from './apply.js';
import { stopCheckSteps } from './init-stop-check.js';
import { install } from './install.js';
import { printUpdateJson } from './update-report.js';
import type { UpdatePlanned, UpdateRun } from './update-run.js';

function plural(count: number, one: string, many: string): string {
  return `${String(count)} ${count === 1 ? one : many}`;
}

function sayDiffs(run: UpdateRun, planned: UpdatePlanned): void {
  const { say, paint } = run.asking.report;
  for (const [file, text] of planned.plan.writes) {
    const diff = unifiedDiff(file, textAt(run.rootReal, file), text ?? undefined);
    if (diff === '') continue;
    say();
    for (const line of diffLines(diff, paint)) say(line);
  }
}

/**
 * `--check` (#40): writes nothing, and exits 1 when applying the plan would write anything (files, sidecars, moves,
 * the config, the lock or blobs), else 2 while a sidecar waits for review, else 0; with `--dry-run`, after the diff.
 */
export function finishCheck(run: UpdateRun, planned: UpdatePlanned): number {
  const { say } = run.asking.report;
  const sidecars = pendingSidecars(planned.plan, run.brand);
  if (run.flags.dryRun === true) sayDiffs(run, planned);
  const changes = planned.written.length;
  const exitCode = changes > 0 ? 1 : sidecars.length > 0 ? 2 : 0;
  say();
  if (exitCode === 1) say(`Check: update would change ${plural(changes, 'path', 'paths')}.`);
  if (exitCode === 2) {
    say(
      `Check: nothing to change, but ${plural(sidecars.length, 'sidecar waits', 'sidecars wait')} for review:`,
    );
    for (const line of sidecarLines(sidecars, run.brand)) say(line);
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

/** `--dry-run` (#40): a unified diff of every file the plan writes, the config included, and nothing written. */
export function finishUpdateDryRun(run: UpdateRun, planned: UpdatePlanned): number {
  sayDiffs(run, planned);
  run.asking.report.say();
  run.asking.report.say('Dry run: nothing was written.');
  printUpdateJson(run, planned, null, { exitCode: 0, nextSteps: [] });
  return 0;
}

// Claude Code loads instructions, settings and hooks when it starts; sidecars and the kit's own state it never loads.
function updateSteps(run: UpdateRun, planned: UpdatePlanned, sidecars: readonly string[]): string[] {
  const shown = new Set(sidecars);
  const loaded = planned.written.some(
    (path) => !path.startsWith(`${run.brand.stateDir}/`) && !shown.has(path),
  );
  return [...(loaded ? [RESTART_STEP] : []), ...stopCheckSteps(planned, run.brand)];
}

function sayDone(
  run: UpdateRun,
  applied: ApplyResult,
  sidecars: readonly string[],
  steps: readonly string[],
): void {
  const { say } = run.asking.report;
  const backup = applied.backup === undefined ? '' : ` A backup of what changed is in ${applied.backup}.`;
  say(escapeUnprintable(`Done.${backup}`));
  if (sidecars.length === 0 && steps.length === 0) return;
  say();
  for (const line of stepLines(sidecars, steps, run.brand)) say(line);
}

/**
 * Applies the plan update showed through `install`, which refuses it when a file, the lock or the config changed
 * since, then reports where the backup is, the sidecars to review and commit with the lock, and the Next steps:
 * restart Claude Code when it changed what Claude Code loads, then the stop check's. Exit 2 while any sidecar waits
 * for review, else 0.
 */
export function applyUpdate(run: UpdateRun, planned: UpdatePlanned): number {
  const { say, warn } = run.asking.report;
  const options = { kit: run.kit, modules: planned.modules, brand: run.brand };
  const { applied } = install(run.rootReal, planned.tree, options, planned.plan);
  for (const warning of applied.warnings) warn(warning);
  const sidecars = pendingSidecars(planned.plan, run.brand);
  const steps = updateSteps(run, planned, sidecars);
  say();
  if (applied.changed) {
    sayDone(run, applied, sidecars, steps);
  } else if (sidecars.length > 0) {
    say('Nothing to change, but sidecars still wait for review:');
    for (const line of sidecarLines(sidecars, run.brand)) say(line);
  } else {
    say('Nothing to change: the project already matches the kit.');
  }
  const exitCode = sidecars.length > 0 ? 2 : 0;
  printUpdateJson(run, planned, applied, { exitCode, nextSteps: applied.changed ? steps : [] });
  return exitCode;
}
