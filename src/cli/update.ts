import path from 'node:path';
import { UsageError } from '../core/errors.js';
import { withoutHelpers } from '../core/parts.js';
import { pathSafetyProblem } from '../core/path-safety.js';
import { escapeUnprintable, quoted } from '../core/text.js';
import { CANCELLED } from './cancelled.js';
import type { CommandSetup, Session } from './context.js';
import { commandsMovedWarnings } from './commands-moved.js';
import { badge } from './look/blocks.js';
import { fold, page } from './look/lines.js';
import type { Theme } from './look/theme.js';
import { foreignWarnings } from './plugin-offer.js';
import { newModuleLines, stayingOff, staysOff } from './module-news.js';
import { droppedLines, presetLine, stackLine } from './plan-lines.js';
import { takesProtection } from './plan-rows.js';
import type { Reporter } from './reporter.js';
import { startRun } from './run.js';
import { agreesToPlan, screenFor, stoppedPage, tell } from './screen.js';
import { clashWarnings } from './slash-clashes.js';
import { conflictStyle, leftConflictWarnings } from './update-conflicts.js';
import { agreementWarnings, agrees, type StopAgreement, stopAgreement } from './stop-agreement.js';
import { applyUpdate, finishCheck, finishNoRestore, finishUpdateDryRun } from './update-finish.js';
import { planUpdateRun } from './update-project.js';
import { updatePlanLines } from './update-report.js';
import { turnsGuardsOff, type UpdateFlags, type UpdatePlanned, type UpdateRun } from './update-run.js';
import { everyFile, updatePage } from './update-screen.js';
import { type Unasked, unaskedCommands } from './unasked-commands.js';
import { goAheadUpdate, updateWarnings } from './update-warnings.js';

const EXIT_HELP = `
Where you and the kit both changed a Markdown file or block, update merges the two. A conflict is marked in the
file, or with --conflict rej goes to a .rej file beside it; what cannot be merged goes to a sidecar.

update exits 0 when done or with nothing to change, 1 on an error or a cancel, and 2 while a sidecar or a conflict
waits for you, from this run or before. With --check it writes nothing, and exits 1 when it would change anything,
else 2 while a sidecar or a conflict waits, else 0. With --dry-run, or a --restore with nothing to put back, it
writes nothing and exits 0. With --json it prints one line, and none on an error, whose message goes to stderr.`;

// Every warning goes to stderr as it is printed, and into the run's list, which --json reports.
function recording(report: Reporter, warnings: string[]): Reporter {
  return {
    ...report,
    warn: (text) => {
      warnings.push(text);
      report.warn(text);
    },
  };
}

function refusedRestore(given: string, problem: string, hint: string): UsageError {
  return new UsageError({ file: '--restore', location: quoted(given), problem, hint });
}

// A shell may put ./ or Windows separators in the path for --restore, and the kit names its paths without them.
function updateFlags(given: UpdateFlags): UpdateFlags {
  const { restore } = given;
  if (restore === undefined) return given;
  if (given.check === true) {
    const hint = 'run update --check and update --restore <path> one at a time';
    throw refusedRestore(restore, 'cannot go with --check, which writes nothing', hint);
  }
  const normal = path.posix.normalize(restore.replaceAll('\\', '/'));
  const problem = pathSafetyProblem(normal);
  if (problem !== undefined) {
    const hint = 'name a project path as the kit writes it, such as CLAUDE.md';
    throw refusedRestore(restore, `is refused: it ${problem}`, hint);
  }
  return { ...given, restore: normal };
}

/** One run of `command`, update or one that ends in update's plan, from its flags and the global ones. */
export function startUpdate(session: Session, given: UpdateFlags, command = 'update'): UpdateRun {
  const flags = updateFlags(given);
  const run = startRun(session, command);
  const warnings: string[] = [];
  const asking = { ...run.asking, report: recording(run.asking.report, warnings) };
  return { ...run, command, flags, asking, warnings };
}

// A --restore moves the project to no other kit version, so it has no such line.
function kitLines(run: UpdateRun, from: string | null): string[] {
  const to = run.kit.version;
  const { restore } = run.flags;
  if (restore !== undefined) return [`Restore: ${restore}, as ${run.brand.displayName} ${to} writes it`];
  if (from === null) return [`Kit: ${to}, with no lock yet`];
  return from === to ? [] : [`Kit: ${from} to ${to}`];
}

function restoresNothing({ flags }: UpdateRun, { plan }: UpdatePlanned): boolean {
  return flags.restore !== undefined && !plan.writes.has(flags.restore);
}

function asksForYes(run: UpdateRun, planned: UpdatePlanned): boolean {
  const { check, dryRun } = run.flags;
  return run.asking.interactive && check !== true && dryRun !== true && !restoresNothing(run, planned);
}

function planLines(run: UpdateRun, planned: UpdatePlanned): string[] {
  const { paint, fold: folded } = run.asking.report;
  return [
    ...kitLines(run, planned.from).map(escapeUnprintable),
    presetLine(planned.next.config.preset),
    stackLine(planned.stack, planned.profile),
    folded(`Modules: ${withoutHelpers(planned.modules, run.session.catalog).join(', ')}`),
    ...droppedLines(planned.dropped),
    ...newModuleLines(run, planned),
    '',
    paint('bold', 'Plan:'),
    ...updatePlanLines(run, planned),
  ];
}

function showPlan(run: UpdateRun, planned: UpdatePlanned, agreement: StopAgreement | undefined): void {
  tell(run.session, { lines: planLines(run, planned), page: (theme) => updatePage(theme, run, planned) });
  const { warn } = run.asking.report;
  const asks = asksForYes(run, planned);
  const chance = { asks, interactive: asks, seen: run.stopSeen, brand: run.brand };
  const warnings = [
    ...updateWarnings(run, planned, agreement, asks && planned.written.length > 0),
    ...foreignWarnings(run),
    ...commandsMovedWarnings(planned, run),
    ...clashWarnings(planned.slashClashes, run.brand),
    ...(run.flags.check === true ? [] : leftConflictWarnings(planned.plan)),
    ...agreementWarnings(agreement, chance),
  ];
  for (const warning of warnings) warn(warning);
}

/** Ends a run the user cancelled, with its exit code. */
export function cancelled(run: UpdateRun): number {
  // Only an answer cancels a run, and only a screen asks.
  tell(run.session, { page: stoppedPage });
  return 1;
}

const SAFETY_OFF = 'Then nothing stops dangerous commands or leaked passwords here.';
const GUARD_ANSWERS = { no: 'No, keep the guards', yes: 'Yes, turn them off' };

function questionOf({ choice, flags }: UpdateRun): string {
  const [part = ''] = choice?.ids ?? [];
  if (choice !== undefined) return `Turn ${part} ${choice.isOn ? 'on' : 'off'}?`;
  return flags.restore === undefined
    ? 'Update these files?'
    : `Put ${escapeUnprintable(flags.restore)} back?`;
}

// The last yes of a person at a terminal; a script gives it with --yes.
async function agreesOnScreen(run: UpdateRun, planned: UpdatePlanned, theme: Theme): Promise<boolean> {
  const show = (text: string): void => {
    run.session.context.output.stdout(text);
  };
  const isSafetyOff = turnsGuardsOff(run);
  if (isSafetyOff) show(`\n${page(fold(theme, badge(theme, 'danger', SAFETY_OFF)))}`);
  // With --yes the last screen says it at once.
  const [off] = run.asking.interactive ? stayingOff(run, planned) : [];
  if (off !== undefined) {
    const now = `${staysOff(off, ' for now')} Yes saves your choice until the project has that.`;
    show(`\n${page(fold(theme, badge(theme, 'look', now)))}`);
  }
  return agreesToPlan(run.asking, show, {
    command: run.command,
    question: questionOf(run),
    careful: isSafetyOff || takesProtection(planned.plan.ops),
    ...(isSafetyOff ? { words: GUARD_ANSWERS } : {}),
    everyFile: () => everyFile(theme, run, planned),
  });
}

async function goAhead(
  run: UpdateRun,
  planned: UpdatePlanned,
  unasked: Unasked | undefined,
): Promise<boolean> {
  const theme = screenFor(run.session);
  if (theme === undefined) return goAheadUpdate(run, planned, unasked);
  return goAheadUpdate(run, planned, unasked, () => agreesOnScreen(run, planned, theme));
}

// Said before the plan is made, so that an error while planning has its title; a screen has its own.
function sayTitle({ session, asking, brand, command, root }: UpdateRun): void {
  if (screenFor(session) !== undefined) return;
  const { say, paint } = asking.report;
  say(paint('bold', `${brand.displayName} ${command} in ${escapeUnprintable(root)}`));
}

/** Plans the run, shows the plan, then checks, prints the diff or asks and applies; returns the exit code. */
export async function runUpdate(run: UpdateRun): Promise<number> {
  sayTitle(run);
  const planned = planUpdateRun(run);
  const agreement = stopAgreement(run, planned);
  showPlan(run, planned, agreement);
  if (run.flags.check === true) return finishCheck(run, planned);
  if (restoresNothing(run, planned)) return finishNoRestore(run, planned);
  if (run.flags.dryRun === true) return finishUpdateDryRun(run, planned);
  const writes = planned.written.length > 0;
  const unasked = writes ? unaskedCommands(run, planned, agreement) : undefined;
  if (writes && !(await goAhead(run, planned, unasked))) return cancelled(run);
  const yes = await agrees(run, agreement, { byFlag: false, seen: unasked?.stopId ?? run.stopSeen });
  if (yes === CANCELLED) return cancelled(run);
  return applyUpdate(run, planned, { agreement, yes });
}

/**
 * `update`: renders the config anew with the running kit, merging the user's edits and never losing one.
 * With `--restore <path>` it puts the kit's content back at that one path.
 */
export const setupUpdate: CommandSetup = (command, session) => {
  command
    .option('--dry-run', 'Print the plan and a diff of the files you have, and write nothing')
    .option(
      '--check',
      'Write nothing; exit 1 when update would change anything, else 2 while a sidecar or conflict waits',
    )
    .option(
      '--conflict <style>',
      'Where a merge conflict goes: markers, in the file (default), or rej, in a .rej file beside it',
    )
    .option(
      '--restore <path>',
      'Put the kit content back at one path, after a backup, and change nothing else',
    )
    .option('--verbose', 'List every file in the plan, and print every diff with --dry-run')
    .addHelpText('after', EXIT_HELP)
    .action(async (given: Omit<UpdateFlags, 'conflict'> & { conflict?: string }) => {
      const { conflict, ...flags } = given;
      const style = conflict === undefined ? {} : { conflict: conflictStyle(conflict) };
      session.finish(await runUpdate(startUpdate(session, { ...flags, ...style })));
    });
};
