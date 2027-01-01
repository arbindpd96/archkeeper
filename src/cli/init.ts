import { configPath } from '../core/config.js';
import { detectStack } from '../core/detect.js';
import type { SkillSource } from '../core/config-schema.js';
import { offerKeys } from '../core/json-keys.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { type OptedOut, optOutOwnable } from '../core/opt-out.js';
import type { Ownable } from '../core/plan-types.js';
import { checkRulesOwnable, RELAXED } from '../core/relaxed-rules.js';
import { skillsOwnable } from '../core/skill-delivery.js';
import { condensePlan, summarizePlan } from '../core/plan-summary.js';
import type { StackProfile } from '../core/stack-profile.js';
import { escapeUnprintable } from '../core/text.js';
import { agentNoteWarnings } from './agent-notes.js';
import { installPlanLine } from './compose-install.js';
import type { CommandSetup, Session } from './context.js';
import { type Agent, agentOptions, agentsFlag, chooseAgents } from './init-agents.js';
import { confirmApply, goOnWithoutGit, goOnWithoutGuards, guardsLeftOut } from './asking.js';
import { checkInitFlags, choosePreset, guardsOffWarning, stackFlag } from './init-answers.js';
import {
  type ConfigAnswers,
  type ExistingConfig,
  moduleChanges,
  readExistingConfig,
  withConfig,
} from './project-config.js';
import {
  askedCommandWarnings,
  goOnWithCommands,
  shownCommandWarnings,
  toolRisks,
} from './init-config-commands.js';
import { plannedWrites } from './apply-changes.js';
import { applyPlanned, finishDryRun } from './init-finish.js';
import { guidedRun } from './init-guided.js';
import { detectedLines } from './init-report.js';
import {
  condensedPlanLines,
  droppedLines,
  formatLines,
  planLines,
  presetLine,
  stackLine,
  stateLines,
  verboseHintLines,
} from './plan-lines.js';
import { reporterFor, warnProblems } from './reporter.js';
import { ownHooksWarnings } from './init-own-hooks.js';
import { permissionOptions } from './init-permissions.js';
import { lintHint, lintLines, settleLint, withoutKitLint } from './init-lint.js';
import type { InitFlags, InitPlanned, InitRun } from './init-run.js';
import { ownedHooks, type Planned } from './run.js';
import { offerKeptWarnings, skillsFlag, skillWarnings } from './init-skills.js';
import { leftBySpecKit, offerSpecKit, type SpecKitCancelled } from './init-spec-kit.js';
import { settleModules } from './init-tools.js';
import { initValues } from './init-values.js';
import { optOutsOf, unknownOptOutReports, unrecordedOptOuts } from './init-opt-out.js';
import { planProject, previousLock } from './install.js';
import { renderedTree, treeToWrite } from './kit-tree.js';
import { presetWarnings, rulesKeptWarnings } from './permission-warnings.js';
import { chooseOffer, offeredTree } from './plugin-offer.js';
import { projectRoot } from './project-root.js';
import { projectView } from './project-view.js';
import { goOnWithChecks, newCheckWarnings } from './relaxed-checks.js';
import { agreementWarnings, agrees, type StopAgreement, stopAgreement } from './stop-agreement.js';
import { tableWarnings } from './tokens-table.js';
import { kitSchema, movedSchema } from './update-config.js';
import { leftConflictWarnings } from './update-conflicts.js';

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

// One object for all that is recorded as module options: a second spread of `options` would drop the first. The guided
// answers, the agents and the permission preset never set the same module.
function optionAnswers(
  run: InitRun,
  agents: readonly Agent[] | undefined,
  existing: ExistingConfig | undefined,
  remove: readonly string[],
): Pick<ConfigAnswers, 'options'> {
  const options = {
    ...run.options,
    ...agentOptions(run, agents, existing).options,
    ...permissionOptions(run.flags.permissions, remove),
  };
  return Object.keys(options).length === 0 ? {} : { options };
}

// Init removes only what the config itself says: an optOut entry, the skill copies once the plugin brings the skills, an
// offer of the plugin that is taken back, or an allow rule whose command the config no longer lets run unasked.
function ownableBy(run: InitRun, optOuts: readonly OptedOut[], source: SkillSource): Ownable {
  const manifests = [...run.session.catalog.modules.values()].map((kit) => kit.manifest);
  const optedOut = optOutOwnable(optOuts);
  const skillCopy = skillsOwnable(manifests, source, run.brand);
  const offer = offerKeys(run.brand);
  return (path, entry) =>
    optedOut(path, entry) ||
    skillCopy(path, entry) ||
    checkRulesOwnable(path, entry) ||
    (path === SETTINGS_FILE && offer.includes(entry ?? ''));
}

async function planInit(
  run: InitRun,
  profile: StackProfile,
  existing: ExistingConfig | undefined,
  preset: string,
): Promise<InitPlanned | SpecKitCancelled> {
  const stackGiven = stackFlag(run.flags.stack);
  const changes = moduleChanges(run.flags.modules, existing?.config, run.session.catalog);
  const agents = await chooseAgents(run, existing);
  if (agents === null) return 'cancelled';
  const offerPlugin = await chooseOffer(run, existing);
  if (offerPlugin === null) return 'cancelled';
  const stackAnswer = stackGiven === undefined ? {} : { stack: stackGiven };
  const plugin = { skills: run.flags.skills, offerPlugin };
  const recorded = { ...optionAnswers(run, agents, existing, changes.remove), ...plugin };
  const answers = { preset, ...changes, ...stackAnswer, ...recorded };
  const settled = await settleModules(run, profile, existing, answers);
  if (settled === undefined) return 'cancelled';
  const { stack, tools, options, resolution } = settled;
  const next = movedSchema(settled.next, run.kit.version, run.brand);
  // Before the plan reads the project, so that Spec Kit's files are there first and count as the user's.
  const composed = await offerSpecKit(run, existing, next);
  if (typeof composed === 'string') return composed;
  warnProblems(run.asking.report, settled.warnings);
  const kits = resolution.modules;
  warnProblems(run.asking.report, unknownOptOutReports(kits, options, run.brand));
  const modules = kits.map((kit) => kit.manifest.id);
  const lock = previousLock(run.rootReal, run.kit, run.brand);
  const source = next.config.skills;
  const values = initValues(run, profile, stack, { kits, lock, skills: source });
  const rendered = renderedTree(kits, { stack, options, tools, values }, source, run.brand);
  const lint = settleLint(run.rootReal, profile, lock, rendered);
  const tree = offeredTree(run, treeToWrite(run, lint.tree), next.config);
  const optOuts = optOutsOf(kits, options, run.brand);
  const ownable = ownableBy(run, optOuts, source);
  const installPlan = planProject(run.rootReal, tree, { kit: run.kit, modules, brand: run.brand, ownable });
  const optedOut = unrecordedOptOuts(optOuts, lock, installPlan.ops);
  const plan = withConfig(installPlan, next, existing, run.brand);
  const written = plannedWrites(run.rootReal, plan, run.brand);
  const hooksKept = ownedHooks(lock, run.brand);
  const risks = toolRisks(run, { modules, hooksKept, next });
  const { dropped } = resolution;
  const planned = { profile, existing, next, stack, modules, dropped, tree, plan, written, optedOut };
  const before = { previousLock: lock, lockFormat: lock?.lockfileVersion, hooksKept };
  return { ...planned, ...before, agents: agents ?? [], lintLeft: lint.left, ...risks, ...composed };
}

function planListing(run: InitRun, planned: InitPlanned): string[] {
  const { paint } = run.asking.report;
  const summaries = summarizePlan(planned.plan);
  const state = [...stateLines(planned.written, run.brand), ...formatLines(planned, run.brand)];
  const { lintLeft } = planned;
  if (run.flags.verbose === true) {
    return [...planLines(summaries, paint), ...state, ...lintLines(run, lintLeft)];
  }
  const rows = condensePlan(summaries);
  const short = [...condensedPlanLines(rows, paint), ...state];
  return [...short, ...lintHint(verboseHintLines(rows), lintLeft)];
}

// --stop-check is a yes too, to the command init detects.
function hookWarnings(run: InitRun, planned: Planned, agreement: StopAgreement | undefined): string[] {
  const byFlag = run.flags.stopCheck === true && agreement?.detected === true;
  const asks = (run.asking.interactive || byFlag) && run.flags.dryRun !== true;
  return [
    ...presetWarnings(run, planned),
    ...rulesKeptWarnings(run, planned),
    ...newCheckWarnings(run, planned, run.flags.permissions === RELAXED),
    ...ownHooksWarnings(run, planned),
    ...shownCommandWarnings(planned, run.brand, agreement),
    ...agreementWarnings(agreement, { asks, brand: run.brand }),
  ];
}

function showPlan(run: InitRun, planned: InitPlanned, agreement: StopAgreement | undefined): void {
  const { say, paint, fold } = run.asking.report;
  say(presetLine(planned.next.config.preset));
  say(stackLine(planned.stack));
  say(fold(`Modules: ${planned.modules.join(', ')}`));
  for (const line of droppedLines(planned.dropped)) say(line);
  say();
  say(paint('bold', 'Plan:'));
  for (const line of planListing(run, planned)) say(line);
  if (run.flags.installSuperpowers === true) say(installPlanLine(run.session.catalog.compose.superpowers));
  const guards = guardsLeftOut(planned.next.config);
  const installed = planned.hooksKept.length > 0;
  if (guards.length > 0) run.asking.report.warn(guardsOffWarning(guards, installed, run.brand));
  if (planned.optedOut.length > 0) {
    run.asking.report.warn(
      `optOut in ${configPath(run.brand)} leaves out ${planned.optedOut.join(', ')}, so these protections are ` +
        'off for everyone who runs init with this config',
    );
  }
  const warnings = [
    ...skillWarnings(planned, run),
    ...offerKeptWarnings(planned, run.brand),
    ...leftConflictWarnings(planned.plan),
    ...hookWarnings(run, planned, agreement),
    ...agentNoteWarnings(run, planned),
    ...tableWarnings(run, planned),
  ];
  for (const warning of warnings) run.asking.report.warn(warning);
}

function cancelled(run: InitRun, specKit?: Planned['specKit'] | SpecKitCancelled): number {
  const left = leftBySpecKit(specKit);
  const wrote =
    left === undefined ? 'Nothing was written.' : `${run.brand.displayName} wrote nothing. ${left}`;
  run.asking.report.say(`Cancelled. ${wrote}`);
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
async function goAhead(
  run: InitRun,
  planned: Planned,
  agreement: StopAgreement | undefined,
): Promise<boolean> {
  const leftOut = [...guardsLeftOut(planned.next.config), ...planned.optedOut];
  if (!(await goOnWithoutGuards(run.asking, leftOut))) return false;
  if (!(await goOnWithChecks(run, planned, run.flags.permissions === RELAXED))) return false;
  const commands = askedCommandWarnings(planned, run.brand, agreement);
  if (!(await goOnWithCommands(run.asking, commands))) return false;
  const git = planned.gitBefore ?? run.session.context.gitState(run.rootReal);
  const guided = run.flags.guided === true;
  return (await goOnWithoutGit(run.asking, git, run.root, guided)) && confirmApply(run.asking);
}

async function runInit(started: InitRun): Promise<number> {
  const { asking, session } = started;
  const profile = detect(started);
  const existing = readExistingConfig(started.rootReal, started.brand);
  if (existing !== undefined) {
    // Throws for a config of a newer kit, which must stop init before its first question.
    kitSchema(existing.text, started.kit.version, started.brand);
    asking.report.say(`Using ${escapeUnprintable(configPath(started.brand))}, as update would.`);
  }
  const run = started.flags.guided === true ? await guidedRun(started, profile, existing) : started;
  if (run === undefined) return cancelled(started);
  const preset = await choosePreset(asking, session.catalog, {
    flag: run.flags.preset,
    configured: existing?.config.preset,
  });
  if (preset === undefined) return cancelled(run);
  const planned = await planInit(run, profile, existing, preset);
  if (typeof planned === 'string') return cancelled(run, planned);
  const agreement = stopAgreement(run, planned);
  const show = (): void => {
    showPlan(run, planned, agreement);
  };
  if (run.flags.dryRun === true) return finishDryRun(run, planned, show);
  show();
  const writes = planned.written.length > 0;
  if (writes && !(await goAhead(run, planned, agreement))) return cancelled(run, planned.specKit);
  const given = { byFlag: run.flags.stopCheck === true, byPlan: writes };
  return applyPlanned(run, planned, { agreement, yes: await agrees(run, agreement, given) });
}

/** `init` (#27): detect the stack, show the plan, ask, then write it; scripted with flags, --yes or no terminal. */
export const setupInit: CommandSetup = (command, session) => {
  const { catalog } = session;
  const presets = catalog.presets.map((preset) => preset.name).join(', ');
  command
    .option('--preset <name>', `The preset: ${presets} (default ${catalog.defaultPreset})`)
    .option('--modules <list>', 'Modules to add or leave out, such as +knowledge,-format-on-edit')
    .option('--stack <list>', 'The stack, kept in the config: ts, python, ts,python or none')
    .option('--dry-run', 'Print the plan and a diff of the files you have, and write nothing')
    .option('--verbose', 'List every file in the plan, and print every diff with --dry-run')
    .option('--stop-check', 'Turn on the stop check (full preset) with the detected test command')
    .option('--with <list>', 'Print how to add superpowers, speckit or both, and record it')
    .option('--install-superpowers', 'Also install the Superpowers plugin, without asking; needs the network')
    .option('--agents <list>', 'Other coding agents you use: codex, cursor, copilot, gemini', agentsFlag)
    .option(
      '--skills <from>',
      'Where the skills come from: local (default) or plugin; kept in the config',
      skillsFlag,
    )
    .option('--offer-plugin', 'With --skills plugin: offer it to everyone on the project')
    .option('--no-offer-plugin', 'Take the offer back')
    .option(
      '--permissions <preset>',
      'strict asks before a push, publish or release, normal (default) does not; relaxed lets your checks run unasked',
    )
    .option('--guided', 'New to this? Answer plain questions, then start with a small guided task')
    .action(async (flags: InitFlags) => {
      session.finish(await runInit(startRun(session, flags)));
    });
};
