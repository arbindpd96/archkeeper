import { escapeUnprintable } from '../core/text.js';
import type { CommandSetup, Session } from './context.js';
import { presetLine } from './init-answers.js';
import { droppedLines, type Reporter, reporterFor } from './init-report.js';
import { projectRoot } from './project-root.js';
import { applyUpdate, finishCheck, finishUpdateDryRun } from './update-finish.js';
import { planUpdateRun } from './update-project.js';
import { updatePlanLines } from './update-report.js';
import type { UpdateFlags, UpdatePlanned, UpdateRun } from './update-run.js';
import { goAheadUpdate, updateWarnings } from './update-warnings.js';

const EXIT_HELP = `
update exits 0 when done or with nothing to change, 1 on an error or a cancel, and 2 while a sidecar waits for
review, written now or by an earlier run. With --check it writes nothing, and exits 1 when it would change anything,
else 2 while a sidecar waits, else 0.`;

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

function startUpdate(session: Session, flags: UpdateFlags): UpdateRun {
  const { context, info } = session;
  const globals = session.flags();
  const [root, rootReal] = projectRoot(context, globals.cwd, 'update');
  const [json, yes] = [globals.json === true, globals.yes === true];
  const warnings: string[] = [];
  const report = recording(reporterFor(context.output, json), warnings);
  const interactive = context.interactive && !yes && !json;
  return {
    session,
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

// The kit version a run moves the project to, when the lock names another one or there is none yet.
function kitLines(from: string | null, to: string): string[] {
  if (from === null) return [`Kit: ${to}, with no lock yet`];
  return from === to ? [] : [`Kit: ${from} to ${to}`];
}

function showPlan(run: UpdateRun, planned: UpdatePlanned): void {
  const { say, paint, warn } = run.asking.report;
  for (const line of kitLines(planned.from, run.kit.version)) say(line);
  say(presetLine(planned.next.config.preset));
  say(`Stack: ${planned.stack.join(', ') || 'none'}`);
  say(`Modules: ${planned.modules.join(', ')}`);
  for (const line of droppedLines(planned.dropped)) say(line);
  say();
  say(paint('bold', 'Plan:'));
  for (const line of updatePlanLines(run, planned)) say(line);
  for (const warning of updateWarnings(run, planned)) warn(warning);
}

async function runUpdate(run: UpdateRun): Promise<number> {
  const { say, paint } = run.asking.report;
  say(paint('bold', `${run.brand.displayName} update in ${escapeUnprintable(run.root)}`));
  const planned = planUpdateRun(run);
  showPlan(run, planned);
  if (run.flags.check === true) return finishCheck(run, planned);
  if (run.flags.dryRun === true) return finishUpdateDryRun(run, planned);
  if (planned.written.length > 0 && !(await goAheadUpdate(run, planned))) {
    say('Cancelled. Nothing was written.');
    return 1;
  }
  return applyUpdate(run, planned);
}

/**
 * `update` (#40): re-renders from the config with the running kit, never overwriting a user edit, shows the plan and
 * its warnings, then `--check`, the `--dry-run` diff, or, after a yes, the apply; scripted with --yes, --json or no
 * terminal.
 */
export const setupUpdate: CommandSetup = (command, session) => {
  command
    .option('--dry-run', 'Print the plan and a unified diff, and write nothing')
    .option(
      '--check',
      'Write nothing; exit 1 when update would change anything, else 2 while a sidecar waits',
    )
    .option('--verbose', 'List every file in the plan instead of a summary by folder')
    .addHelpText('after', EXIT_HELP)
    .action(async (flags: UpdateFlags) => {
      session.finish(await runUpdate(startUpdate(session, flags)));
    });
};
