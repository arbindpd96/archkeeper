import { existsSync } from 'node:fs';
import path from 'node:path';
import { WORDS } from '../core/command-words.js';
import { UsageError } from '../core/errors.js';
import { lockFilePath } from '../core/lock.js';
import { catalogOwnership } from '../core/ownable.js';
import { pluginUninstallCommand, skillsPluginId } from '../core/skill-delivery.js';
import { escapeUnprintable } from '../core/text.js';
import { planUninstall, type UninstallPlan } from '../core/uninstall-plan.js';
import { agentNotesLine } from './agent-notes.js';
import { applyPlan, type ApplyResult } from './apply.js';
import { CANCELLED, type Cancelled } from './cancelled.js';
import { superpowersStaysLine } from './compose-install.js';
import type { CommandSetup, Session } from './context.js';
import { type Asking, askingOf, confirmApply } from './asking.js';
import { badge, rows } from './look/blocks.js';
import { fold, page } from './look/lines.js';
import type { Theme } from './look/theme.js';
import { noticeRows } from './plan-rows.js';
import { nothingToRemovePage, removedPage, removePage } from './remove-screen.js';
import { sayDiffs } from './reporter.js';
import { startRun } from './run.js';
import { agreesToPlan, screenFor } from './screen.js';
import {
  doneLines,
  namedRemovals,
  printUninstallJson,
  uninstallNotices,
  uninstallPlanLines,
} from './uninstall-report.js';
import { stateFolder } from './update-legacy.js';
import type { Notice } from './update-report.js';
import {
  readUninstallState,
  type UninstallFlags,
  type UninstallRun,
  type UninstallState,
} from './uninstall-state.js';

const EXIT_HELP = `
${WORDS.remove} exits 0 when everything the kit added is gone, 1 on an error or a cancel, and 2 when it kept what it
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
  const asking = askingOf(session);
  refuseScriptedForce(flags, asking);
  return { ...startRun(session, WORDS.remove, asking), flags };
}

function plannedRun(run: UninstallRun): Planned {
  const manifests = [...run.session.catalog.modules.values()].map((kit) => kit.manifest);
  const ownership = catalogOwnership(manifests, run.brand);
  const state = readUninstallState(run, ownership);
  const plan = (force: boolean): UninstallPlan =>
    planUninstall(state.input, { ownership, brand: run.brand, force });
  return { state, plain: plan(false), forced: plan(true) };
}

// What the plain plan keeps and --force would remove: the user's changes to kit files, blocks and entries.
function forcible({ plain, forced }: Planned): number {
  const named = (kept: UninstallPlan['kept'][number]): string => JSON.stringify([kept.path, kept.entry]);
  const stays = new Set(forced.kept.map(named));
  return plain.kept.filter((kept) => !stays.has(named(kept))).length;
}

function finishDryRun(run: UninstallRun, plan: UninstallPlan, force: boolean): number {
  const { say } = run.asking.report;
  const kept = [...plan.writes].flatMap(([file, text]) => (text === null ? [] : [[file, text] as const]));
  sayDiffs(run, new Map(kept));
  say();
  say('Dry run: nothing was written.');
  printUninstallJson(run, plan, { applied: null, exitCode: 0, force });
  return 0;
}

// The plan without --force may differ beyond the forced rows, so it is shown before the yes.
// A block that the larger set had to keep, so as not to change a file's imports, may go in the smaller one.
function showPlain(run: UninstallRun, planned: Planned): void {
  const theme = screenFor(run.session);
  if (theme !== undefined) {
    showScreen(run, theme, planned, planned.plain);
    return;
  }
  const { say } = run.asking.report;
  say('Keeping what you changed; the plan without --force is:');
  for (const line of uninstallPlanLines(run, planned.plain, planned.state.input.lock, 0)) say(line);
}

function everyRow(run: UninstallRun, planned: Planned, plan: UninstallPlan): Notice[] {
  const verbose = { ...run, flags: { ...run.flags, verbose: true } };
  return uninstallNotices(verbose, plan, planned.state.input.lock);
}

function showScreen(run: UninstallRun, theme: Theme, planned: Planned, plan: UninstallPlan): void {
  const facts = {
    root: run.root,
    plan,
    named: namedRemovals(plan),
    forcible: run.flags.force === true ? 0 : forcible(planned),
    stays: [agentNotesLine(run.rootReal, plan.ops), superpowersStaysLine(run)].filter(
      (sentence) => sentence !== undefined,
    ),
    ...(run.flags.verbose === true ? { every: everyRow(run, planned, plan) } : {}),
  };
  run.session.context.output.stdout(removePage(theme, facts, run.brand));
}

function isSetUp(run: UninstallRun): boolean {
  const { legacy } = stateFolder(run.rootReal, run.brand);
  return legacy !== undefined || existsSync(path.join(run.rootReal, run.brand.stateDir));
}

/** The whole run for a person at a terminal: one plan, one question with No picked, and how it ended. */
async function removeOnScreen(run: UninstallRun, theme: Theme): Promise<number> {
  const show = (text: string): void => {
    run.session.context.output.stdout(text);
  };
  if (!isSetUp(run)) {
    show(nothingToRemovePage(theme, run.brand));
    return 1;
  }
  const planned = plannedRun(run);
  const shown = run.flags.force === true ? planned.forced : planned.plain;
  showScreen(run, theme, planned, shown);
  if (run.flags.dryRun === true) return finishDryRun(run, shown, run.flags.force === true);
  const plan = await chosenPlan(run, planned);
  const question = {
    command: WORDS.remove,
    question: `Remove ${run.brand.displayName} from this project?`,
    careful: true,
    everyFile: () => rows(theme, noticeRows(everyRow(run, planned, plan === CANCELLED ? shown : plan))),
  };
  if (plan === CANCELLED || !(await agreesToPlan(run.asking, show, question))) {
    show(page(fold(theme, badge(theme, 'note', 'Stopped. Nothing was removed.'))));
    return 1;
  }
  const { backup } = applied(run, plan, planned);
  show(removedPage(theme, { plan, backup, pluginCommand: pluginCommand(run) }));
  return plan.kept.length > 0 ? 2 : 0;
}

// --force lists what the user changed as rows that go, then asks, defaulting to no; --yes answers it in a script.
async function chosenPlan(run: UninstallRun, planned: Planned): Promise<UninstallPlan | Cancelled> {
  if (run.flags.force !== true) return planned.plain;
  const count = forcible(planned);
  if (count === 0 || run.asking.yes) return planned.forced;
  const what =
    count === 1 ? 'the kit file, block or entry' : `the ${String(count)} kit files, blocks and entries`;
  const answer = await run.asking.prompter.confirm(`Also remove ${what} you changed?`, false);
  if (answer === undefined) return CANCELLED;
  if (answer) return planned.forced;
  showPlain(run, planned);
  return planned.plain;
}

// The plugin and its line in the settings are the user's, who ran the command that installed it.
function pluginCommand({ session: { context }, rootReal, brand }: UninstallRun): string | undefined {
  const plugin = context.pluginsFor(rootReal, context.home).installed(skillsPluginId(brand));
  return plugin === undefined ? undefined : pluginUninstallCommand(plugin.scope, brand);
}

function applied(run: UninstallRun, plan: UninstallPlan, planned: Planned): ApplyResult {
  const expected = new Map(plan.expected).set(lockFilePath(run.brand), planned.state.hash);
  const result = applyPlan(run.rootReal, { ...plan, expected }, run.brand);
  for (const warning of result.warnings) run.asking.report.warn(warning);
  return result;
}

function applyUninstall(run: UninstallRun, plan: UninstallPlan, planned: Planned): number {
  const { say } = run.asking.report;
  const result = applied(run, plan, planned);
  const force = plan === planned.forced && run.flags.force === true;
  say();
  for (const line of doneLines(plan, result)) say(line);
  const command = pluginCommand(run);
  if (command !== undefined) {
    say(`The Claude Code plugin stays installed. To remove it, run: ${command}`);
  }
  const exitCode = plan.kept.length > 0 ? 2 : 0;
  printUninstallJson(run, plan, { applied: result, exitCode, force });
  return exitCode;
}

async function runUninstall(run: UninstallRun): Promise<number> {
  const theme = screenFor(run.session);
  if (theme !== undefined) return removeOnScreen(run, theme);
  const { say, paint } = run.asking.report;
  say(paint('bold', `${run.brand.displayName} ${WORDS.remove} in ${escapeUnprintable(run.root)}`));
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
  if (plan === CANCELLED || !(await confirmApply(run.asking, WORDS.remove))) {
    say('Cancelled. Nothing was written.');
    return 1;
  }
  return applyUninstall(run, plan, planned);
}

/**
 * `uninstall`: removes what the kit added and the user left as it was, and lists all that stays (ADR-0014).
 * With `--force`, after a yes, what the user changed goes too. The backup stays.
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
