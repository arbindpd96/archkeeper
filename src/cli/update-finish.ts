import type { Brand } from '../core/brand.js';
import { npxLine } from '../core/command-words.js';
import { counted, escapeUnprintable } from '../core/text.js';
import { doneLine, RESTART_STEP } from './plan-lines.js';
import { countOf } from './plan-rows.js';
import { sayDiffs } from './reporter.js';
import { stopCheckSteps } from './init-stop-check.js';
import { install } from './install.js';
import { choiceSaved, partState, stayingOff, staysOff } from './module-news.js';
import { autoModeSteps } from './permission-warnings.js';
import { isReject, updateStepLines, type Waiting, waitingAfter, waitingLines } from './update-conflicts.js';
import { settleAgreement, type StopAnswer } from './stop-agreement.js';
import { fold, page } from './look/lines.js';
import type { Theme } from './look/theme.js';
import { commandLines, type Said, screenFor, tell } from './screen.js';
import { sharedSteps } from './shared-steps.js';
import { STOP_CHECK, stopCommand } from './stop-option.js';
import { updatedPage } from './updated-screen.js';
import { printUpdateJson } from './update-report.js';
import type { UpdatedFacts, UpdatePlanned, UpdateRun } from './update-run.js';

function waits({ sidecars, conflicts }: Waiting): boolean {
  return sidecars.length + conflicts.length > 0;
}

// The last lines of a run that wrote nothing, after an empty one; a screen gets `shown` instead where that is given.
function tellEnd({ session }: UpdateRun, lines: readonly string[], shown?: Said): void {
  const folded = (theme: Theme): string[] =>
    shown === undefined
      ? lines.filter((line) => line !== '').flatMap((line) => fold(theme, line.trim()))
      : commandLines(theme, shown);
  tell(session, { lines: ['', ...lines], page: (theme) => `\n${page(folded(theme))}` });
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
  const would = `Check: update would change ${counted(changes, 'path')}.`;
  if (exitCode === 1) {
    const see = npxLine('update', '--dry-run');
    const text = `An update would change ${countOf(changes)}. To see them, run ${see}`;
    tellEnd(run, [would], { text, run: [see] });
  } else {
    const nothing = 'Check: nothing to change';
    tellEnd(run, exitCode === 2 ? waitingLines(waiting, run.brand, `${nothing}, but`) : [`${nothing}.`]);
  }
  printUpdateJson(run, planned, null, { exitCode, nextSteps: [] });
  return exitCode;
}

/** Ends a `--restore <path>` with nothing to put back: it says why and writes nothing, not even the lock. */
export function finishNoRestore(run: UpdateRun, planned: UpdatePlanned): number {
  const restore = run.flags.restore ?? '';
  const reasons = planned.plan.ops.filter((op) => op.path === restore).map((op) => op.reason);
  const lineOf = (kit: string): string => {
    const why = [...new Set(reasons)].join('; ') || `${kit} writes nothing there that is missing`;
    return escapeUnprintable(`Nothing to restore in ${restore}: ${why}.`);
  };
  tellEnd(run, [lineOf('the kit')], { text: lineOf(run.brand.displayName) });
  printUpdateJson(run, planned, null, { exitCode: 0, nextSteps: [] });
  return 0;
}

/** Ends a `--dry-run` with the diffs of the files the plan writes, and nothing written. */
export function finishUpdateDryRun(run: UpdateRun, planned: UpdatePlanned): number {
  sayDiffs(run, planned.plan.writes);
  const off = stayingOff(run, planned).map((part) => staysOff(part));
  tellEnd(run, ['Dry run: nothing was written.', ...(off.length === 0 ? [] : ['', ...off])]);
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

function endLines(facts: UpdatedFacts, brand: Brand): string[] {
  const { changed, waiting, steps } = facts;
  if (changed) {
    const isOver = !waits(waiting) && steps.length === 0;
    return [doneLine(facts), ...(isOver ? [] : ['', ...updateStepLines(waiting, steps, brand)])];
  }
  return waits(waiting)
    ? waitingLines(waiting, brand, 'Nothing to change, but')
    : [`Nothing to change: ${partState(facts) ?? 'the project already matches the kit'}.`];
}

/** The last lines of an update for a script: what it did, what waits, the steps and a part that stays off. */
function updatedLines(facts: UpdatedFacts, brand: Brand): string[] {
  const off = facts.staysOff.map((part) => staysOff(part));
  return [
    '',
    ...endLines(facts, brand),
    ...(off.length === 0 ? [] : ['', ...off, choiceSaved(facts.choice).text]),
  ];
}

function turnsOnEmptyStopCheck({ choice }: UpdateRun, { next, stopCheckOff }: UpdatePlanned): boolean {
  if (choice?.isOn !== true || choice.ids[0] !== STOP_CHECK) return false;
  return stopCheckOff !== undefined || (stopCommand(next.config) ?? []).length === 0;
}

/**
 * Applies the plan update showed, then reports; refused when a file, the lock or the config changed since.
 * It exits with 2 while any conflict or sidecar waits, else 0.
 */
export function applyUpdate(run: UpdateRun, plannedBefore: UpdatePlanned, answer: StopAnswer): number {
  const { warn } = run.asking.report;
  const before = screenFor(run.session) && run.session.context.gitState(run.rootReal);
  const options = { kit: run.kit, modules: plannedBefore.modules, brand: run.brand };
  const { applied } = install(run.rootReal, plannedBefore.tree, options, plannedBefore.plan);
  const off = settleAgreement(run, answer.agreement, answer.yes);
  const planned: UpdatePlanned = { ...plannedBefore, stopCheckOff: off };
  for (const warning of applied.warnings) warn(warning);
  const waiting = waitingAfter(planned, run.brand);
  const { changed, backup } = applied;
  const steps = changed ? updateSteps(run, planned, waiting) : [];
  const { choice } = run;
  const facts: UpdatedFacts = {
    ...{ changed, backup, waiting, steps, choice },
    staysOff: stayingOff(run, planned),
    stopRunsNothing: turnsOnEmptyStopCheck(run, planned),
  };
  tell(run.session, {
    lines: updatedLines(facts, run.brand),
    page: (theme) => {
      const git = { noGit: before === 'not-a-repo', openWork: before === 'dirty' };
      // `parts` sends a person here to set the command, so a part that was on already says how once more.
      const told = facts.stopRunsNothing && !changed ? { steps: stopCheckSteps(run, planned, true) } : {};
      // Nothing was asked where nothing changes, so the title stands right above.
      return `${changed ? '' : '\n'}${updatedPage(theme, { ...facts, ...git, ...told }, run.brand)}`;
    },
  });
  const exitCode = waits(waiting) ? 2 : 0;
  printUpdateJson(run, planned, applied, { exitCode, nextSteps: steps });
  return exitCode;
}
