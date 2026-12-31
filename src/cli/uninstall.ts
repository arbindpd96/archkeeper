import { UsageError } from '../core/errors.js';
import { lockFilePath } from '../core/lock.js';
import { catalogCreateOnly, catalogOwnable } from '../core/ownable.js';
import { pluginUninstallCommand, skillsPluginId } from '../core/skill-delivery.js';
import { escapeUnprintable } from '../core/text.js';
import { planUninstall, type UninstallPlan } from '../core/uninstall-plan.js';
import { agentNotesLine } from './agent-notes.js';
import { applyPlan } from './apply.js';
import { superpowersStaysLine } from './compose-install.js';
import type { CommandSetup, Session } from './context.js';
import { type Asking, confirmApply } from './init-answers.js';
import { reporterFor, sayDiffs } from './init-report.js';
import { projectRoot } from './project-root.js';
import { doneLines, printUninstallJson, uninstallPlanLines } from './uninstall-report.js';
import {
  readUninstallState,
  type UninstallFlags,
  type UninstallRun,
  type UninstallState,
} from './uninstall-state.js';

const EXIT_HELP = `
uninstall exits 0 when everything the kit added is gone, 1 on an error or a cancel, and 2 when it kept what it
lists as kept or left, such as a file you changed. With --dry-run it writes nothing and exits 0. With --json it
prints one line, and none on an error, whose message goes to stderr.`;

/** The plans of one uninstall: by default, and with --force, and the state both came from. */
interface Planned {
  readonly state: UninstallState;
  readonly plain: UninstallPlan;
  readonly forced: UninstallPlan;
}

// --force removes what the user changed only after a yes: a terminal asks, and a script says so with --yes.
function refuseScriptedForce(flags: UninstallFlags, asking: Asking): void {
  if (flags.force !== true || flags.dryRun === true || asking.yes || asking.interactive) return;
  throw new UsageError({
    file: '--force',
    location: '',
    problem: asking.json
      ? 'needs a yes to remove what you changed, and --json runs without questions'
      : 'needs a yes to remove what you changed, and there is no terminal to ask on',
    hint: 'pass --yes too, to remove what you changed after a backup, or leave out --force to keep it',
  });
}

function startUninstall(session: Session, flags: UninstallFlags): UninstallRun {
  const { context, info } = session;
  const globals = session.flags();
  const [json, yes] = [globals.json === true, globals.yes === true];
  const report = reporterFor(context.output, json);
  const interactive = context.interactive && !yes && !json;
  const asking = { interactive, yes, json, prompter: context.prompter, report };
  refuseScriptedForce(flags, asking);
  const [root, rootReal] = projectRoot(context, globals.cwd, 'uninstall');
  const kit = { name: context.brand.npmName, version: info.version };
  return { session, flags, root, rootReal, brand: context.brand, kit, asking, json };
}

function plannedRun(run: UninstallRun): Planned {
  const manifests = [...run.session.catalog.modules.values()].map((kit) => kit.manifest);
  const catalog = {
    ownable: catalogOwnable(manifests, run.brand),
    createOnly: catalogCreateOnly(manifests, run.brand),
  };
  const state = readUninstallState(run, catalog);
  const plan = (force: boolean): UninstallPlan =>
    planUninstall(state.input, { ...catalog, brand: run.brand, force });
  return { state, plain: plan(false), forced: plan(true) };
}

// What the plain plan keeps and --force would remove: the user's changes to kit files, blocks and entries.
function forcible({ plain, forced }: Planned): number {
  const named = (kept: UninstallPlan['kept'][number]): string => JSON.stringify([kept.path, kept.entry]);
  const stays = new Set(forced.kept.map(named));
  return plain.kept.filter((kept) => !stays.has(named(kept))).length;
}

/** `--dry-run` (#41): a unified diff of each file uninstall edits and keeps, and nothing written; exit 0. */
function finishDryRun(run: UninstallRun, plan: UninstallPlan, force: boolean): number {
  const { say } = run.asking.report;
  const kept = [...plan.writes].flatMap(([file, text]) => (text === null ? [] : [[file, text] as const]));
  sayDiffs(run, new Map(kept));
  say();
  say('Dry run: nothing was written.');
  printUninstallJson(run, plan, { applied: null, exitCode: 0, force });
  return 0;
}

// After a no, the plan without --force is shown before the yes, since it may differ beyond the forced rows: a block
// the larger forced set had to keep, so as not to change a file's imports, may go in the smaller one.
function showPlain(run: UninstallRun, planned: Planned): void {
  const { say } = run.asking.report;
  say('Keeping what you changed; the plan without --force is:');
  for (const line of uninstallPlanLines(run, planned.plain, planned.state.input.lock, 0)) say(line);
}

// --force lists what the user changed as rows that go, then asks, defaulting to no; --yes answers it in a script.
async function chosenPlan(run: UninstallRun, planned: Planned): Promise<UninstallPlan | undefined> {
  if (run.flags.force !== true) return planned.plain;
  const count = forcible(planned);
  if (count === 0 || run.asking.yes) return planned.forced;
  const what =
    count === 1 ? 'the kit file, block or entry' : `the ${String(count)} kit files, blocks and entries`;
  const answer = await run.asking.prompter.confirm(`Also remove ${what} you changed?`, false);
  if (answer === false) showPlain(run, planned);
  return answer === undefined ? undefined : answer ? planned.forced : planned.plain;
}

// The plugin and its line in the settings are the user's, who ran the command that installed it.
function sayPluginLeft({ session: { context }, rootReal, brand, asking }: UninstallRun): void {
  const plugin = context.pluginsFor(rootReal, context.home).installed(skillsPluginId(brand));
  if (plugin === undefined) return;
  const command = pluginUninstallCommand(plugin.scope, brand);
  asking.report.say(`The Claude Code plugin stays installed. To remove it, run: ${command}`);
}

function applyUninstall(run: UninstallRun, plan: UninstallPlan, planned: Planned): number {
  const { say, warn } = run.asking.report;
  const expected = new Map(plan.expected).set(lockFilePath(run.brand), planned.state.hash);
  const applied = applyPlan(run.rootReal, { ...plan, expected }, run.brand);
  for (const warning of applied.warnings) warn(warning);
  const force = plan === planned.forced && run.flags.force === true;
  say();
  for (const line of doneLines(plan, applied)) say(line);
  sayPluginLeft(run);
  const exitCode = plan.kept.length > 0 ? 2 : 0;
  printUninstallJson(run, plan, { applied, exitCode, force });
  return exitCode;
}

async function runUninstall(run: UninstallRun): Promise<number> {
  const { say, paint } = run.asking.report;
  say(paint('bold', `${run.brand.displayName} uninstall in ${escapeUnprintable(run.root)}`));
  const planned = plannedRun(run);
  const force = run.flags.force === true;
  const shown = force ? planned.forced : planned.plain;
  say();
  say(paint('bold', 'Plan:'));
  const unforced = force ? 0 : forcible(planned);
  for (const line of uninstallPlanLines(run, shown, planned.state.input.lock, unforced)) say(line);
  const notes = agentNotesLine(run.rootReal, shown.ops);
  if (notes !== undefined) say(notes);
  const superpowers = superpowersStaysLine(run);
  if (superpowers !== undefined) say(superpowers);
  if (run.flags.dryRun === true) return finishDryRun(run, shown, force);
  const plan = await chosenPlan(run, planned);
  if (plan === undefined || !(await confirmApply(run.asking, 'uninstall'))) {
    say('Cancelled. Nothing was written.');
    return 1;
  }
  return applyUninstall(run, plan, planned);
}

/**
 * `uninstall` (#41, ADR-0014): removes what the kit added and the user left as the kit wrote it, and with `--force`,
 * after a yes, what the user changed too; keeps and lists everything else; shows the plan, then the `--dry-run` diff,
 * or, after a yes, the apply, which backs up every path first and keeps that backup; scripted with --yes or --json.
 */
export const setupUninstall: CommandSetup = (command, session) => {
  command
    .option('--dry-run', 'Print the plan and a diff of each file it edits and keeps, and write nothing')
    .option('--force', 'Also remove the kit files, blocks and entries you changed, after a yes and a backup')
    .option('--verbose', 'List every file in the plan instead of a summary by folder')
    .addHelpText('after', EXIT_HELP)
    .action(async (flags: UninstallFlags) => {
      session.finish(await runUninstall(startUninstall(session, flags)));
    });
};
