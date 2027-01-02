import { WORDS } from '../core/command-words.js';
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
import { CANCELLED } from './cancelled.js';
import { installPlanLine } from './compose-install.js';
import type { CommandSetup, Session } from './context.js';
import { type Agent, AGENTS, agentOptions, agentsFlag, chooseAgents } from './init-agents.js';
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
import { warnProblems } from './reporter.js';
import { ownHooksWarnings } from './init-own-hooks.js';
import { permissionOptions } from './init-permissions.js';
import { lintHint, lintLines, withoutKitLint } from './init-lint.js';
import type { InitFlags, InitPlanned, InitRun } from './init-run.js';
import { ownedHooks, type Planned, startRun } from './run.js';
import { offerKeptWarnings, skillsFlag, skillWarnings } from './init-skills.js';
import { leftBySpecKit, offerSpecKit, type SpecKitCancelled } from './init-spec-kit.js';
import { settleModules } from './init-tools.js';
import { unrecordedOptOuts } from './init-opt-out.js';
import { planProject, previousLock } from './install.js';
import { presetWarnings, rulesKeptWarnings } from './permission-warnings.js';
import { chooseOffer } from './plugin-offer.js';
import { projectView } from './project-view.js';
import { goOnWithChecks, newCheckWarnings } from './relaxed-checks.js';
import { renderProject } from './render-project.js';
import { agreementWarnings, agrees, type StopAgreement, stopAgreement } from './stop-agreement.js';
import { tableWarnings } from './tokens-table.js';
import { kitSchema, movedSchema } from './update-config.js';
import { leftConflictWarnings } from './update-conflicts.js';

interface PartsFlag {
  readonly parts?: string;
}

// `--modules` was the first name of `--parts` and works for good. A run with both takes both lists, `--parts` last.
function withParts({ parts, ...flags }: InitFlags & PartsFlag): InitFlags {
  if (parts === undefined) return flags;
  return { ...flags, modules: flags.modules === undefined ? parts : `${flags.modules},${parts}` };
}

function startInit(session: Session, given: InitFlags & PartsFlag): InitRun {
  const flags = withParts(given);
  checkInitFlags(flags, session.catalog);
  return { ...startRun(session, WORDS.setup), flags };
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

// Init removes only what the config itself gives up: an optOut entry, skill copies or an offer taken back.
// It also removes an allow rule whose command the config no longer lets run unasked.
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
  if (agents === CANCELLED) return CANCELLED;
  const offerPlugin = await chooseOffer(run, existing);
  if (offerPlugin === CANCELLED) return CANCELLED;
  const stackAnswer = stackGiven === undefined ? {} : { stack: stackGiven };
  const recorded = { ...optionAnswers(run, agents, existing, changes.remove), offerPlugin };
  const answers = { preset, ...changes, ...stackAnswer, ...recorded, skills: run.flags.skills };
  const settled = await settleModules(run, profile, existing, answers);
  if (settled === CANCELLED) return CANCELLED;
  const next = movedSchema(settled.next, run.kit.version, run.brand);
  // Before the plan reads the project, so that Spec Kit's files are there first and count as the user's.
  const composed = await offerSpecKit(run, existing, next);
  if (typeof composed !== 'object') return composed;
  warnProblems(run.asking.report, settled.warnings);
  const lock = previousLock(run.rootReal, run.kit, run.brand);
  const rendered = renderProject(run, { ...settled, next }, { profile, lock });
  const { tree, modules, optOuts, lintLeft, slashClashes } = rendered;
  const ownable = ownableBy(run, optOuts, next.config.skills);
  const installPlan = planProject(run.rootReal, tree, { kit: run.kit, modules, brand: run.brand, ownable });
  const optedOut = unrecordedOptOuts(optOuts, lock, installPlan.ops);
  const plan = withConfig(installPlan, next, existing, run.brand);
  const written = plannedWrites(run.rootReal, plan, run.brand);
  const hooksKept = ownedHooks(lock, run.brand);
  const risks = toolRisks(run, { modules, hooksKept, next });
  const { stack, resolution } = settled;
  const { dropped } = resolution;
  const planned = { profile, existing, next, stack, modules, dropped, tree, plan, written, optedOut };
  const before = { previousLock: lock, lockFormat: lock?.lockfileVersion, hooksKept, slashClashes };
  return { ...planned, ...before, agents: agents ?? [], lintLeft, ...risks, ...composed };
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
        `off for everyone who runs ${WORDS.setup} with this config`,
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

function detect(run: InitRun): StackProfile {
  const { say, paint } = run.asking.report;
  say(paint('bold', `${run.brand.displayName} ${WORDS.setup} in ${escapeUnprintable(run.root)}`));
  const lock = previousLock(run.rootReal, run.kit, run.brand);
  const profile = detectStack(withoutKitLint(projectView(run.rootReal), lock));
  for (const line of detectedLines(profile)) say(escapeUnprintable(line));
  warnProblems(run.asking.report, profile.warnings);
  return profile;
}

// Only a plan that writes asks anything.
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
  if (run === CANCELLED) return cancelled(started);
  const preset = await choosePreset(asking, session.catalog, {
    flag: run.flags.preset,
    configured: existing?.config.preset,
  });
  if (preset === CANCELLED) return cancelled(run);
  const planned = await planInit(run, profile, existing, preset);
  if (typeof planned !== 'object') return cancelled(run, planned);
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

/** `setup`: detect the stack, show the plan, ask, then write it; scripted with flags, --yes or no terminal. */
export const setupInit: CommandSetup = (command, session) => {
  const { catalog } = session;
  const presets = catalog.presets.map((preset) => preset.name).join(', ');
  command
    .option('--preset <name>', `The preset: ${presets} (default ${catalog.defaultPreset})`)
    .option('--parts <list>', 'Modules to add or leave out, such as +knowledge,-format-on-edit')
    .addOption(command.createOption('--modules <list>').hideHelp())
    .option('--stack <list>', 'The stack, kept in the config: ts, python, ts,python or none')
    .option('--dry-run', 'Print the plan and a diff of the files you have, and write nothing')
    .option('--verbose', 'List every file in the plan, and print every diff with --dry-run')
    .option('--stop-check', 'Turn on the stop check (full preset) with the detected test command')
    .option('--with <list>', 'Print how to add superpowers, speckit or both, and record it')
    .option('--install-superpowers', 'Also install the Superpowers plugin, without asking; needs the network')
    .option('--agents <list>', `Other coding agents you use: ${AGENTS.join(', ')}`, agentsFlag)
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
      session.finish(await runInit(startInit(session, flags)));
    });
};
