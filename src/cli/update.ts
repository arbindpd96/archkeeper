import path from 'node:path';
import { UsageError } from '../core/errors.js';
import { pathSafetyProblem } from '../core/path-safety.js';
import { escapeUnprintable, quoted } from '../core/text.js';
import type { CommandSetup, Session } from './context.js';
import { presetLine } from './init-answers.js';
import { skillWarnings } from './init-skills.js';
import { newModuleLines } from './module-news.js';
import { droppedLines, stackLine } from './plan-lines.js';
import { type Reporter, reporterFor } from './reporter.js';
import { projectRoot } from './project-root.js';
import { conflictStyle, leftConflictWarnings } from './update-conflicts.js';
import { agreementWarnings, agrees, type StopAgreement, stopAgreement } from './stop-agreement.js';
import { applyUpdate, finishCheck, finishNoRestore, finishUpdateDryRun } from './update-finish.js';
import { planUpdateRun } from './update-project.js';
import { updatePlanLines } from './update-report.js';
import type { UpdateFlags, UpdatePlanned, UpdateRun } from './update-run.js';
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

// --restore names a project path as the kit writes it, so a shell's ./ or a Windows separator is taken away; a path
// outside the project, or one the kit would never write, is refused before anything is read.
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
  const { context, info } = session;
  const globals = session.flags();
  const flags = updateFlags(given);
  const [root, rootReal] = projectRoot(context, globals.cwd, command);
  const [json, yes] = [globals.json === true, globals.yes === true];
  const warnings: string[] = [];
  const report = recording(reporterFor(context.output, json), warnings);
  const interactive = context.interactive && !yes && !json;
  return {
    session,
    command,
    flags,
    root,
    rootReal,
    brand: context.brand,
    kit: { name: context.brand.npmName, version: info.version },
    asking: { interactive, yes, json, prompter: context.prompter, report },
    json,
    warnings,
  };
}

// The kit version a run moves the project to, when the lock names another one or there is none yet; --restore
// moves no version, and takes the one path from the running kit.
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

function showPlan(run: UpdateRun, planned: UpdatePlanned, agreement: StopAgreement | undefined): void {
  const { say, paint, fold, warn } = run.asking.report;
  for (const line of kitLines(run, planned.from)) say(escapeUnprintable(line));
  say(presetLine(planned.next.config.preset));
  say(stackLine(planned.stack));
  say(fold(`Modules: ${planned.modules.join(', ')}`));
  for (const line of [...droppedLines(planned.dropped), ...newModuleLines(run, planned)]) say(line);
  say();
  say(paint('bold', 'Plan:'));
  for (const line of updatePlanLines(run, planned)) say(line);
  const warnings = [
    ...updateWarnings(run, planned, agreement),
    ...skillWarnings(planned, run),
    ...(run.flags.check === true ? [] : leftConflictWarnings(planned.plan)),
    ...agreementWarnings(agreement, { asks: asksForYes(run, planned), brand: run.brand }),
  ];
  for (const warning of warnings) warn(warning);
}

/** Ends a run the user cancelled, with its exit code. */
export function cancelled(run: UpdateRun): number {
  run.asking.report.say('Cancelled. Nothing was written.');
  return 1;
}

/** Plans the run, shows the plan, then checks, prints the diff or asks and applies; returns the exit code. */
export async function runUpdate(run: UpdateRun): Promise<number> {
  const { say, paint } = run.asking.report;
  say(paint('bold', `${run.brand.displayName} ${run.command} in ${escapeUnprintable(run.root)}`));
  const planned = planUpdateRun(run);
  const agreement = stopAgreement(run, planned);
  showPlan(run, planned, agreement);
  if (run.flags.check === true) return finishCheck(run, planned);
  if (restoresNothing(run, planned)) return finishNoRestore(run, planned);
  if (run.flags.dryRun === true) return finishUpdateDryRun(run, planned);
  const writes = planned.written.length > 0;
  if (writes && !(await goAheadUpdate(run, planned, agreement))) return cancelled(run);
  const yes = await agrees(run, agreement, { byFlag: false, byPlan: writes });
  return applyUpdate(run, planned, { agreement, yes });
}

/**
 * `update` (#40): re-renders from the config with the running kit, merging a user edit and never losing one, or with
 * `--restore <path>` puts the kit content back at that one path; shows the plan and its warnings, then `--check`, the
 * `--dry-run` diff, or, after a yes, the apply; scripted with --yes, --json or no terminal.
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
