import path from 'node:path';
import type { CodingAgent } from '../core/agents.js';
import { WORDS } from '../core/command-words.js';
import { configPath } from '../core/config.js';
import { detectStack } from '../core/detect.js';
import { offerKeys } from '../core/json-keys.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { type OptedOut, optOutOwnable } from '../core/opt-out.js';
import type { Ownable } from '../core/plan-types.js';
import { checkRulesOwnable, RELAXED } from '../core/relaxed-rules.js';
import type { StackProfile } from '../core/stack-profile.js';
import { escapeUnprintable } from '../core/text.js';
import { CANCELLED, type Cancelled } from './cancelled.js';
import type { CommandSetup, Session } from './context.js';
import type { GitState } from './git-state.js';
import { agentOptions, agentsFlag, chooseAgents } from './init-agents.js';
import { confirmApply, warnWithoutGit } from './asking.js';
import { checkInitFlags, stackFlag } from './init-answers.js';
import {
  type ConfigAnswers,
  type ExistingConfig,
  moduleChanges,
  readExistingConfig,
  withConfig,
} from './project-config.js';
import { toolRisks } from './init-config-commands.js';
import { plannedWrites } from './apply-changes.js';
import { applyPlanned, finishDryRun, sayInPlace } from './init-finish.js';
import { guidedRun } from './init-guided.js';
import { detectedLines } from './init-report.js';
import { mark } from './look/banner.js';
import { warnProblems } from './reporter.js';
import { permissionOptions } from './init-permissions.js';
import { withoutKitLint } from './init-lint.js';
import type { InitFlags, InitPlanned, InitRun } from './init-run.js';
import { ownedHooks, type Planned, startRun } from './run.js';
import { offerSpecKit, type SpecKitCancelled } from './init-spec-kit.js';
import { settleModules } from './init-tools.js';
import { unrecordedOptOuts } from './init-opt-out.js';
import { planProject, previousLock } from './install.js';
import { projectView } from './project-view.js';
import { goOnWithChecks } from './relaxed-checks.js';
import { renderProject } from './render-project.js';
import { asksForSize, sayPlan, showPlan, warnOfPlan } from './setup-plan.js';
import { extrasHelp } from './setup-ready.js';
import { sizeGate } from './setup-screens.js';
import { screenFor, shortFolder } from './screen.js';
import { askSize, haltBeforeSetupInPerson, sayStopped } from './setup-talk.js';
import { agrees, type StopAgreement, stopAgreement } from './stop-agreement.js';
import { type Halt, type Unasked, unaskedCommands } from './unasked-commands.js';
import { kitSchema, movedSchema } from './update-config.js';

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
  const run = startRun(session, WORDS.setup);
  const inPerson = screenFor(session) !== undefined;
  const asks = run.asking.interactive && (flags.dryRun !== true || flags.guided === true);
  const asking = { ...run.asking, interactive: asks };
  return { ...run, asking, flags, inPerson, agreesByFlag: flags.stopCheck === true };
}

// One object for all that is recorded as module options: a second spread of `options` would drop the first. The guided
// answers, the agents and the permission preset never set the same module.
function optionAnswers(
  run: InitRun,
  agents: readonly CodingAgent[] | undefined,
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

// Init removes only what the config itself gives up: an optOut entry, or the offer the kit no longer makes.
// It also removes an allow rule whose command the config no longer lets run unasked.
function ownableBy(run: InitRun, optOuts: readonly OptedOut[]): Ownable {
  const optedOut = optOutOwnable(optOuts);
  const offer = offerKeys(run.brand);
  return (path, entry) =>
    optedOut(path, entry) ||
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
  const stackAnswer = stackGiven === undefined ? {} : { stack: stackGiven };
  const recorded = optionAnswers(run, agents, existing, changes.remove);
  const answers = { preset, ...changes, ...stackAnswer, ...recorded };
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
  const ownable = ownableBy(run, optOuts);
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
  const { stopSeen } = settled;
  return { ...planned, ...before, agents: agents ?? [], lintLeft, stopSeen, ...risks, ...composed };
}

function stopped(run: InitRun, specKit?: Planned['specKit'] | SpecKitCancelled, instead?: Halt): number {
  sayStopped(run, specKit, instead);
  return 1;
}

function detect(run: InitRun): StackProfile {
  const lock = previousLock(run.rootReal, run.kit, run.brand);
  const profile = detectStack(withoutKitLint(projectView(run.rootReal), lock));
  if (!run.inPerson) {
    const { say, paint } = run.asking.report;
    say(paint('bold', `${run.brand.displayName} ${WORDS.setup} in ${escapeUnprintable(run.root)}`));
    for (const line of detectedLines(profile)) say(escapeUnprintable(line));
  }
  warnProblems(run.asking.report, profile.warnings);
  return profile;
}

function configOf(run: InitRun): ExistingConfig | undefined {
  const existing = readExistingConfig(run.rootReal, run.brand);
  if (existing === undefined) return undefined;
  // Throws for a config of a newer kit, which must stop init before its first question.
  kitSchema(existing.text, run.kit.version, run.brand);
  if (!run.inPerson) {
    run.asking.report.say(`Using ${escapeUnprintable(configPath(run.brand))}, as update would.`);
  }
  return existing;
}

async function choosePreset(run: InitRun, existing: ExistingConfig | undefined): Promise<string | Cancelled> {
  const { asking, session, brand } = run;
  const known = run.flags.preset ?? existing?.config.preset;
  if (known !== undefined || !asking.interactive) return known ?? session.catalog.defaultPreset;
  asking.report.show(sizeGate(asking.report.theme, path.basename(run.root), brand));
  return askSize(asking, session.catalog);
}

// A dumb terminal shows no screen and can still answer; with --yes nobody is asked and the screen is there.
function isWithPerson({ inPerson, asking }: InitRun): boolean {
  return inPerson || asking.interactive;
}

// Only a plan that writes asks anything; a run without a person either has its yes in a flag or stops here.
async function haltBeforeSetup(
  run: InitRun,
  planned: InitPlanned,
  given: { readonly unasked: Unasked | undefined; readonly git: GitState },
): Promise<Halt | undefined> {
  if (isWithPerson(run)) return haltBeforeSetupInPerson(run, planned, given);
  await goOnWithChecks(run, planned, run.flags.permissions === RELAXED);
  warnWithoutGit(run.asking, given.git, run.root);
  await confirmApply(run.asking);
  return undefined;
}

// Whoever is not asked for the size sees at least which command runs, and where.
function showWhere(run: InitRun, existing: ExistingConfig | undefined): void {
  if (asksForSize(run, existing)) return;
  const { asking, root, brand } = run;
  const { theme, show } = asking.report;
  show(mark(theme, WORDS.setup, shortFolder(theme, path.basename(root)), brand));
}

async function runInit(started: InitRun): Promise<number> {
  const profile = detect(started);
  const existing = configOf(started);
  if (started.inPerson) showWhere(started, existing);
  const run = started.flags.guided === true ? await guidedRun(started, profile, existing) : started;
  if (run === CANCELLED) return stopped(started);
  const preset = await choosePreset(run, existing);
  if (preset === CANCELLED) return stopped(run);
  const planned = await planInit(run, profile, existing, preset);
  if (typeof planned !== 'object') return stopped(run, planned);
  const agreement = stopAgreement(run, planned);
  if (run.flags.dryRun === true) {
    return finishDryRun(run, planned, () => {
      printPlan(run, planned, agreement);
    });
  }
  // A person first answers what is open, then sees the plan.
  if (isWithPerson(run)) warnOfPlan(run, planned, agreement);
  else printPlan(run, planned, agreement);
  return askAndApply(run, planned, agreement);
}

function printPlan(run: InitRun, planned: InitPlanned, agreement: StopAgreement | undefined): void {
  if (run.inPerson) showPlan(run, planned);
  else sayPlan(run, planned);
  warnOfPlan(run, planned, agreement);
}

async function askAndApply(
  run: InitRun,
  planned: InitPlanned,
  agreement: StopAgreement | undefined,
): Promise<number> {
  const writes = planned.written.length > 0;
  const unasked = writes ? unaskedCommands(run, planned, agreement) : undefined;
  const git = planned.gitBefore ?? run.session.context.gitState(run.rootReal);
  const halt = writes ? await haltBeforeSetup(run, planned, { unasked, git }) : undefined;
  if (halt !== undefined) return stopped(run, planned.specKit, halt);
  if (run.inPerson && !writes) sayInPlace(run, planned);
  const given = { byFlag: run.agreesByFlag, seen: unasked?.stopId ?? planned.stopSeen };
  const yes = await agrees(run, agreement, given);
  if (yes === CANCELLED) return stopped(run, planned.specKit);
  return applyPlanned(run, planned, { agreement, yes }, git);
}

/** `setup`: detect the stack, show the plan, ask, then write it; scripted with flags, --yes or no terminal. */
export const setupInit: CommandSetup = (command, session) => {
  const { catalog } = session;
  const presets = catalog.presets.map((preset) => preset.name).join(', ');
  const agentIds = catalog.agents.map(({ id }) => id);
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
    .option('--agents <list>', `Other coding agents you use: ${agentIds.join(', ')}`, (value) =>
      agentsFlag(value, catalog.agents),
    )
    .option(
      '--permissions <preset>',
      'strict asks before a push, publish or release, normal (default) does not; relaxed lets your checks run unasked',
    )
    .option('--guided', 'New to this? Answer plain questions, then start with a small guided task')
    .addHelpText('after', extrasHelp)
    .action(async (flags: InitFlags) => {
      session.finish(await runInit(startInit(session, flags)));
    });
};
