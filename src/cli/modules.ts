import path from 'node:path';
import { detectStack } from '../core/detect.js';
import { npxLine, WORDS } from '../core/command-words.js';
import { UsageError } from '../core/errors.js';
import type { Catalog } from '../core/loader.js';
import { helperWords, isHelper, partIds, partsOf } from '../core/parts.js';
import type { CommandReport } from '../core/report-schema.js';
import { REPORT_VERSION } from '../core/report-version.js';
import type { StackProfile } from '../core/stack-profile.js';
import { RETIRED_HINT, RETIRED_MODULES } from '../core/retired-modules.js';
import { quoted } from '../core/text.js';
import { CANCELLED, type Cancelled } from './cancelled.js';
import type { CommandSetup, Session } from './context.js';
import { withoutKitLint } from './init-lint.js';
import { chooseStopCheck, waitingStopCheck } from './init-stop-check.js';
import { settle, type Settled } from './init-tools.js';
import { previousLock } from './install.js';
import { fold, page } from './look/lines.js';
import { jsonLine } from './output.js';
import { type PartsFacts, partsPage } from './parts-screen.js';
import { type ExistingConfig, moduleChanges, readExistingConfig } from './project-config.js';
import { projectView } from './project-view.js';
import type { Reporter } from './reporter.js';
import { screenFor, tell } from './screen.js';
import { STOP_CHECK, stopCommand } from './stop-option.js';
import { cancelled, runUpdate, startUpdate } from './update.js';
import { moduleWords } from './update-config.js';
import type { ModuleChoice, UpdateFlags, UpdateRun } from './update-run.js';

type ModulesReport = Extract<CommandReport, { command: 'modules' }>;

const COMMAND = WORDS.parts;
const BASE = 'base';
// The second word of each line worked first, and works for good.
const ACTIONS: ReadonlyMap<string | undefined, boolean> = new Map([
  ['on', true],
  ['enable', true],
  ['off', false],
  ['disable', false],
]);
const HELP = `
Without words it lists every part and whether it is on, and writes nothing. on and off change modules.add and
modules.remove in the config, then do what update does: show the plan, ask, back up and write. A newer version brings
its other updates along. off keeps what you changed and the documents you write in, such as decisions and memories.
base stays on; ${WORDS.remove} takes the whole setup out. The exit codes are update's.`;

function refuse(problem: string, hint: string, ...run: readonly string[]): never {
  throw new UsageError({ file: COMMAND, location: '', problem, hint, run });
}

// The fewest letters to add, take out or change to turn one word into the other.
function editsBetween(from: string, to: string): number {
  let row = Array.from({ length: to.length + 1 }, (_, index) => index);
  for (let at = 0; at < from.length; at += 1) {
    const next = [at + 1];
    for (let index = 0; index < to.length; index += 1) {
      const changed = (row[index] ?? 0) + (to[index] === from[at] ? 0 : 1);
      next.push(Math.min(changed, (row[index + 1] ?? 0) + 1, (next[index] ?? 0) + 1));
    }
    row = next;
  }
  return row.at(-1) ?? 0;
}

function refuseHelper(id: string, catalog: Catalog): never {
  const { problem, hint } = helperWords(id, catalog);
  refuse(problem, hint);
}

// Turning off a module that is gone, or that only comes with others, takes its name out of the config.
function checkId(id: string, catalog: Catalog, isOn: boolean): void {
  if (isHelper(id, catalog) && isOn) refuseHelper(id, catalog);
  if (catalog.modules.has(id)) return;
  if (RETIRED_MODULES.has(id)) {
    if (isOn) refuse(`${id} is no module any more`, RETIRED_HINT);
    return;
  }
  const near = partIds(catalog)
    .map((name) => [editsBetween(id, name), name] as const)
    .sort(([left], [right]) => left - right)
    .slice(0, 3);
  const names = near.map(([, name]) => name).join(', ');
  const all = npxLine('parts', '--verbose');
  refuse(`${quoted(id)} is not a part`, `the closest are ${names}; to see them all, run ${all}`, all);
}

// Every module `id` needs, through others too.
function needsOf(id: string, catalog: Catalog, found = new Set<string>()): Set<string> {
  for (const need of catalog.modules.get(id)?.manifest.requires ?? []) {
    if (found.has(need)) continue;
    found.add(need);
    needsOf(need, catalog, found);
  }
  return found;
}

async function agreesToNeeded(run: UpdateRun, id: string, needed: readonly string[]): Promise<boolean> {
  if (needed.length === 0) return true;
  const { asking, flags } = run;
  const names = needed.join(', ');
  const problem = `${id} needs ${names}, left out until now`;
  if (asking.interactive) {
    const all = needed.length === 1 ? 'both' : 'all';
    return (await asking.prompter.confirm(`${id} needs ${names}. Turn on ${all}?`, true)) === true;
  }
  if (!asking.yes && flags.dryRun !== true) refuse(problem, `pass --yes to turn on ${names} too`);
  const said = `${problem}, so this turns on ${names} too.`;
  tell(run.session, { lines: [said], page: (theme) => page(fold(theme, said)) });
  return true;
}

// The stack as update detects it, so the list agrees with what update would install.
function profileOf(run: UpdateRun): StackProfile {
  const lock = previousLock(run.rootReal, run.kit, run.brand);
  return detectStack(withoutKitLint(projectView(run.rootReal), lock));
}

// The stop check runs the project's own commands, so turning its module on asks what init asks.
async function withStopCheck(
  run: UpdateRun,
  existing: ExistingConfig,
  choice: ModuleChoice,
): Promise<Pick<UpdateRun, 'choice' | 'stopSeen'> | Cancelled> {
  const { config } = existing;
  const profile = profileOf(run);
  const lists = moduleChanges(moduleWords(choice), config, run.session.catalog);
  const settled = settle(run, profile, existing, { preset: config.preset, ...lists });
  const asker = { ...run, flags: {}, inPerson: screenFor(run.session) !== undefined, agreesByFlag: false };
  const isNamed = choice.ids.includes(STOP_CHECK);
  const stopCheck = await chooseStopCheck(asker, settled, profile, isNamed);
  if (stopCheck === CANCELLED) return CANCELLED;
  const { options, seen } = stopCheck;
  // Whoever names this part and then says no to its command wants nothing of it, so there is nothing left to ask.
  if (isNamed && options !== undefined && stopCommand({ ...config, options })?.length === 0) return CANCELLED;
  return options === undefined ? { choice } : { choice: { ...choice, options }, stopSeen: seen };
}

function configOf(run: UpdateRun): ExistingConfig | undefined {
  return readExistingConfig(run.rootReal, run.brand);
}

async function change(run: UpdateRun, id: string, isOn: boolean): Promise<number> {
  const existing = configOf(run);
  // update says how to get a missing config back.
  if (existing === undefined) return runUpdate(run);
  const { catalog } = run.session;
  const { add, remove } = existing.config.modules;
  if (!isOn) {
    if (isHelper(id, catalog) && ![...add, ...remove].includes(id)) refuseHelper(id, catalog);
    return runUpdate({ ...run, choice: { ids: [id], isOn } });
  }
  const parts = partIds(catalog);
  const needed = [...needsOf(id, catalog)].filter((need) => remove.includes(need) && parts.includes(need));
  if (!(await agreesToNeeded(run, id, needed))) return cancelled(run);
  const answered = await withStopCheck(run, existing, { ids: [id, ...needed], isOn });
  return answered === CANCELLED ? cancelled(run) : runUpdate({ ...run, ...answered });
}

function stateOf(
  run: UpdateRun,
  existing: ExistingConfig,
): Pick<Settled, 'resolution'> & Pick<PartsFacts, 'stopWaits'> {
  const profile = profileOf(run);
  const { preset, modules } = existing.config;
  const settled = settle(run, profile, existing, { preset, ...modules });
  return { resolution: settled.resolution, stopWaits: waitingStopCheck(run.rootReal, settled, profile) };
}

// Each module, on while the config and the detected tools keep it, with the resolver's reason where it leaves one out.
function moduleRows(
  run: UpdateRun,
  resolution: Pick<Settled['resolution'], 'modules' | 'dropped'> = { modules: [], dropped: [] },
): ModulesReport['modules'] {
  const on = new Set(resolution.modules.map((kit) => kit.manifest.id));
  const why = new Map(resolution.dropped.map(({ id, reason }) => [id, reason]));
  return partsOf(run.session.catalog).map(({ manifest: { id, description } }) => {
    const reason = why.get(id);
    return { id, on: on.has(id), description, ...(reason === undefined ? {} : { reason }) };
  });
}

function partsLines({ parts, isSetUp }: PartsFacts, { paint }: Reporter): string[] {
  const width = Math.max(...parts.map(({ id }) => id.length));
  const lines = parts.map(({ id, on, description, reason }) => {
    const state = on ? paint('green', 'on ') : paint('yellow', 'off');
    const leftOut = reason === undefined ? '' : ` Left out: ${reason}.`;
    return `  ${state}  ${id.padEnd(width)}  ${description}${leftOut}`;
  });
  return isSetUp ? lines : [...lines, `Not set up here yet: run ${npxLine('setup')}.`];
}

function list(run: UpdateRun): number {
  const existing = configOf(run);
  const state = existing === undefined ? undefined : stateOf(run, existing);
  const modules = moduleRows(run, state?.resolution);
  const facts: PartsFacts = {
    folder: path.basename(run.root),
    isSetUp: existing !== undefined,
    parts: modules,
    verbose: run.flags.verbose === true,
    stopWaits: state?.stopWaits,
  };
  tell(run.session, {
    lines: partsLines(facts, run.asking.report),
    page: (theme) => partsPage(theme, facts, run.brand),
  });
  const report: ModulesReport = {
    reportVersion: REPORT_VERSION,
    command: 'modules',
    root: run.root,
    modules,
  };
  if (run.json) run.session.context.output.stdout(jsonLine(report));
  return 0;
}

async function runModules(session: Session, flags: UpdateFlags, words: readonly string[]): Promise<number> {
  const [action, id] = words;
  if (action === undefined) return list(startUpdate(session, flags, COMMAND));
  const isOn = ACTIONS.get(action);
  if (isOn === undefined || id === undefined) {
    const all = npxLine('parts', '--verbose');
    refuse('takes on or off, and the name of one part', `to see the parts, run ${all}`, all);
  }
  checkId(id, session.catalog, isOn);
  if (!isOn && id === BASE) {
    const remove = npxLine('remove');
    const problem = `${BASE} stays on, since every other part needs it`;
    refuse(problem, `to take the whole setup out, run ${remove}`, remove);
  }
  return change(startUpdate(session, flags, COMMAND), id, isOn);
}

/**
 * `parts` lists the modules; `parts on <id>` and `parts off <id>` change the config's lists.
 * They then hand over to update, whose plan, questions, backup and report they share.
 */
export const setupModules: CommandSetup = (command, session) => {
  command
    .argument('[action]', 'on or off')
    .argument('[id]', 'The part, such as knowledge')
    .option('--dry-run', 'Print the plan and a diff of the files you have, and write nothing')
    .option('--verbose', 'Name every part or every file in the plan, and print every diff with --dry-run')
    .addHelpText('after', HELP)
    .action(async (action: string | undefined, id: string | undefined, flags: UpdateFlags) => {
      const words = [action, id].filter((word) => word !== undefined);
      session.finish(await runModules(session, flags, words));
    });
};
