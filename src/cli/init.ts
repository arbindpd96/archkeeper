import { configPath } from '../core/config.js';
import { detectStack } from '../core/detect.js';
import { optOutOwnable } from '../core/opt-out.js';
import { condensePlan, summarizePlan } from '../core/plan-summary.js';
import { render } from '../core/render.js';
import type { StackProfile } from '../core/stack-profile.js';
import { escapeUnprintable } from '../core/text.js';
import type { CommandSetup, Session } from './context.js';
import {
  checkInitFlags,
  choosePreset,
  confirmApply,
  goOnWithoutGit,
  goOnWithoutGuards,
  guardsLeftOut,
  guardsOffWarning,
  moduleChanges,
  ownedHooks,
  presetLine,
  stackFlag,
} from './init-answers.js';
import { type ExistingConfig, readExistingConfig, withConfig } from './init-config.js';
import { configCommandWarnings, goOnWithCommands, toolRisks } from './init-config-commands.js';
import { plannedWrites } from './apply-changes.js';
import { applyPlanned, finishDryRun } from './init-finish.js';
import {
  condensedPlanLines,
  detectedLines,
  droppedLines,
  planLines,
  reporterFor,
  stateLines,
  verboseHintLines,
  warnProblems,
} from './init-report.js';
import { ownHooksWarnings } from './init-own-hooks.js';
import { lintHint, lintLines, settleLint, withoutKitLint } from './init-lint.js';
import type { InitFlags, InitPlanned, InitRun, Planned } from './init-run.js';
import { settleModules } from './init-tools.js';
import { initValues } from './init-values.js';
import { optOutsOf, unknownOptOutReports, unrecordedOptOuts } from './init-opt-out.js';
import { planProject, previousLock } from './install.js';
import { treeToWrite } from './kit-tree.js';
import { projectRoot } from './project-root.js';
import { projectView } from './project-view.js';

function startRun(session: Session, flags: InitFlags): InitRun {
  const { context, info, catalog } = session;
  const globals = session.flags();
  checkInitFlags(flags, catalog);
  const [root, rootReal] = projectRoot(context, globals.cwd, 'init');
  const [json, yes] = [globals.json === true, globals.yes === true];
  const report = reporterFor(context.output, json);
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
  };
}

async function planInit(
  run: InitRun,
  profile: StackProfile,
  existing: ExistingConfig | undefined,
  preset: string,
): Promise<InitPlanned | undefined> {
  const stackGiven = stackFlag(run.flags.stack);
  const changes = moduleChanges(run.flags.modules, existing?.config, run.session.catalog);
  const answers = { preset, ...changes, ...(stackGiven === undefined ? {} : { stack: stackGiven }) };
  const settled = await settleModules(run, profile, existing, answers);
  if (settled === undefined) return undefined;
  const { next, stack, tools, options, resolution } = settled;
  warnProblems(run.asking.report, settled.warnings);
  const kits = resolution.modules;
  warnProblems(run.asking.report, unknownOptOutReports(kits, options, run.brand));
  const modules = kits.map((kit) => kit.manifest.id);
  const lock = previousLock(run.rootReal, run.kit, run.brand);
  const values = initValues(run, profile, stack, { kits, lock });
  const rendered = render(kits, { stack, options, tools, values }, run.brand);
  const lint = settleLint(run.rootReal, profile, lock, rendered);
  const tree = treeToWrite(run, lint.tree);
  const optOuts = optOutsOf(kits, options, run.brand);
  const ownable = optOutOwnable(optOuts);
  const installPlan = planProject(run.rootReal, tree, { kit: run.kit, modules, brand: run.brand, ownable });
  const optedOut = unrecordedOptOuts(optOuts, lock, installPlan.ops);
  const plan = withConfig(installPlan, next, existing, run.brand);
  const written = plannedWrites(run.rootReal, plan, run.brand);
  const hooksKept = ownedHooks(lock, run.brand);
  const risks = toolRisks(run, { modules, hooksKept, next });
  const { dropped } = resolution;
  const planned = { profile, existing, next, stack, modules, dropped, tree, plan, written, optedOut };
  return { ...planned, hooksKept, ...risks, lintLeft: lint.left };
}

function planListing(run: InitRun, planned: InitPlanned): string[] {
  const { paint } = run.asking.report;
  const summaries = summarizePlan(planned.plan);
  const state = stateLines(planned.written, run.brand);
  const { lintLeft } = planned;
  if (run.flags.verbose === true) {
    return [...planLines(summaries, paint), ...state, ...lintLines(run, lintLeft)];
  }
  const rows = condensePlan(summaries);
  const short = [...condensedPlanLines(rows, paint), ...state];
  if (run.flags.dryRun === true) return [...short, ...verboseHintLines(rows), ...lintLines(run, lintLeft)];
  return [...short, ...lintHint(verboseHintLines(rows), lintLeft)];
}

function showPlan(run: InitRun, planned: InitPlanned): void {
  const { say, paint } = run.asking.report;
  say(presetLine(planned.next.config.preset));
  say(`Stack: ${planned.stack.join(', ') || 'none'}`);
  say(`Modules: ${planned.modules.join(', ')}`);
  for (const line of droppedLines(planned.dropped)) say(line);
  say();
  say(paint('bold', 'Plan:'));
  for (const line of planListing(run, planned)) say(line);
  const guards = guardsLeftOut(planned.next.config);
  const installed = planned.hooksKept.length > 0;
  if (guards.length > 0) run.asking.report.warn(guardsOffWarning(guards, installed, run.brand));
  if (planned.optedOut.length > 0) {
    run.asking.report.warn(
      `optOut in ${configPath(run.brand)} leaves out ${planned.optedOut.join(', ')}, so these protections are ` +
        'off for everyone who runs init with this config',
    );
  }
  const warnings = [...ownHooksWarnings(run, planned), ...configCommandWarnings(planned, run.brand)];
  for (const warning of warnings) run.asking.report.warn(warning);
}

function cancelled(run: InitRun): number {
  run.asking.report.say('Cancelled. Nothing was written.');
  return 1;
}

// Step 1 of #27: the detected stack, with a warning for each file detection could not read.
function detect(run: InitRun): StackProfile {
  const { say, paint } = run.asking.report;
  say(paint('bold', `${run.brand.displayName} init in ${escapeUnprintable(run.root)}`));
  const lock = previousLock(run.rootReal, run.kit, run.brand);
  const profile = detectStack(withoutKitLint(projectView(run.rootReal), lock));
  for (const line of detectedLines(profile)) say(escapeUnprintable(line));
  warnProblems(run.asking.report, profile.warnings);
  return profile;
}

// Only a plan that writes asks: about guards the config leaves out, commands it has the hooks run, a folder git cannot
// undo, then for the yes.
async function goAhead(run: InitRun, planned: Planned): Promise<boolean> {
  const leftOut = [...guardsLeftOut(planned.next.config), ...planned.optedOut];
  if (!(await goOnWithoutGuards(run.asking, leftOut))) return false;
  if (!(await goOnWithCommands(run.asking, configCommandWarnings(planned, run.brand)))) return false;
  const git = run.session.context.gitState(run.rootReal);
  return (await goOnWithoutGit(run.asking, git, run.root)) && confirmApply(run.asking);
}

async function runInit(run: InitRun): Promise<number> {
  const { asking, session } = run;
  const profile = detect(run);
  const existing = readExistingConfig(run.rootReal, run.brand);
  if (existing !== undefined) {
    asking.report.say(`Using ${escapeUnprintable(configPath(run.brand))}, as update would.`);
  }
  const preset = await choosePreset(asking, session.catalog, {
    flag: run.flags.preset,
    configured: existing?.config.preset,
  });
  if (preset === undefined) return cancelled(run);
  const planned = await planInit(run, profile, existing, preset);
  if (planned === undefined) return cancelled(run);
  showPlan(run, planned);
  if (run.flags.dryRun === true) return finishDryRun(run, planned);
  if (planned.written.length > 0 && !(await goAhead(run, planned))) return cancelled(run);
  return applyPlanned(run, planned);
}

/** `init` (#27): detect the stack, show the plan, ask, then write it; scripted with flags, --yes or no terminal. */
export const setupInit: CommandSetup = (command, session) => {
  const { catalog } = session;
  const presets = catalog.presets.map((preset) => preset.name).join(', ');
  command
    .option('--preset <name>', `The preset: ${presets} (default ${catalog.defaultPreset})`)
    .option('--modules <list>', 'Modules to add or leave out, such as +knowledge,-format-on-edit')
    .option('--stack <list>', 'The stack, kept in the config: ts, python, ts,python or none')
    .option('--dry-run', 'Print the plan and a unified diff, and write nothing')
    .option('--verbose', 'List every file in the plan instead of a summary by folder')
    .option('--stop-check', 'Turn on the stop check (full preset) with the detected test command')
    .option('--with <list>', 'Print how to add superpowers, speckit or both, and record it; installs nothing')
    .action(async (flags: InitFlags) => {
      session.finish(await runInit(startRun(session, flags)));
    });
};
