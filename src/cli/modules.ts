import { detectStack } from '../core/detect.js';
import { UsageError } from '../core/errors.js';
import type { Catalog } from '../core/loader.js';
import type { CommandReport } from '../core/report-schema.js';
import { quoted } from '../core/text.js';
import type { CommandSetup, Session } from './context.js';
import { moduleChanges } from './init-answers.js';
import { type ExistingConfig, readExistingConfig } from './init-config.js';
import { stopCheckOptions } from './init-stop-check.js';
import { settle } from './init-tools.js';
import { jsonLine } from './output.js';
import { projectView } from './project-view.js';
import { cancelled, runUpdate, startUpdate } from './update.js';
import { stateFolder } from './update-legacy.js';
import type { ModuleChoice, UpdateFlags, UpdateRun } from './update-run.js';

type ModulesReport = Extract<CommandReport, { command: 'modules' }>;

const COMMAND = 'modules';
const HELP = `
Without words it lists every module and whether it is on, and writes nothing. enable and disable change modules.add and
modules.remove in the config, then do what update does: show the plan, ask, back up and write. disable keeps what you
changed and the documents you write in, such as decisions and memories. The exit codes are update's.`;

function refuse(problem: string, hint: string): never {
  throw new UsageError({ file: COMMAND, location: '', problem, hint });
}

/** The edits, each a letter added, taken out or changed, that turn one word into the other. */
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

function checkId(id: string, catalog: Catalog): void {
  if (catalog.modules.has(id)) return;
  const near = [...catalog.modules.keys()]
    .map((name) => [editsBetween(id, name), name] as const)
    .sort(([left], [right]) => left - right)
    .slice(0, 3);
  const names = near.map(([, name]) => name).join(', ');
  refuse(`${quoted(id)} is not a module`, `the closest are ${names}; run ${COMMAND} to list them all`);
}

/** Every module `id` needs, through others too. */
function needsOf(id: string, catalog: Catalog, found = new Set<string>()): Set<string> {
  for (const need of catalog.modules.get(id)?.manifest.requires ?? []) {
    if (found.has(need)) continue;
    found.add(need);
    needsOf(need, catalog, found);
  }
  return found;
}

// What has to go along: on enabling, the needed modules the config leaves out; on disabling, the modules the preset or
// the config names that need this one, those a missing tool leaves out for now included.
function alongWith(id: string, isOn: boolean, existing: ExistingConfig, catalog: Catalog): string[] {
  const { preset, modules } = existing.config;
  if (isOn) return [...needsOf(id, catalog)].filter((need) => modules.remove.includes(need));
  return [...catalog.modules.values()]
    .filter(({ manifest }) => manifest.presets.includes(preset) || modules.add.includes(manifest.id))
    .map(({ manifest }) => manifest.id)
    .filter((other) => !modules.remove.includes(other) && needsOf(other, catalog).has(id));
}

async function agrees(run: UpdateRun, id: string, isOn: boolean, along: readonly string[]): Promise<boolean> {
  if (along.length === 0) return true;
  const { asking, flags } = run;
  const names = along.join(', ');
  const problem = isOn
    ? `${id} needs ${names}, left out until now`
    : `${id} is needed by ${names}, on until now`;
  const word = isOn ? 'on' : 'off';
  if (asking.interactive) {
    return (await asking.prompter.confirm(`${problem}. Turn ${word} ${names} too?`, false)) === true;
  }
  if (!asking.yes && flags.dryRun !== true) refuse(problem, `pass --yes to turn ${word} ${names} too`);
  asking.report.say(`${problem}, so this turns ${word} ${names} too.`);
  return true;
}

// The stop check runs the project's own commands, so turning its module on asks what init asks.
async function withStopCheck(
  run: UpdateRun,
  existing: ExistingConfig,
  words: string,
): Promise<ModuleChoice | undefined> {
  const { config } = existing;
  const profile = detectStack(projectView(run.rootReal));
  const lists = moduleChanges(words, config, run.session.catalog);
  const settled = settle(run, profile, existing, { preset: config.preset, ...lists });
  const options = await stopCheckOptions({ ...run, flags: {} }, settled, profile);
  if (options === null) return undefined;
  return options === undefined ? { words } : { words, options };
}

function configOf(run: UpdateRun): ExistingConfig | undefined {
  return readExistingConfig(run.rootReal, stateFolder(run.rootReal, run.brand).reading);
}

async function change(run: UpdateRun, id: string, isOn: boolean): Promise<number> {
  const existing = configOf(run);
  // update says how to get a missing config back.
  if (existing === undefined) return runUpdate(run);
  const along = alongWith(id, isOn, existing, run.session.catalog);
  if (!(await agrees(run, id, isOn, along))) return cancelled(run);
  const words = [id, ...along].map((name) => `${isOn ? '+' : '-'}${name}`).join(',');
  const choice = isOn ? await withStopCheck(run, existing, words) : { words };
  return choice === undefined ? cancelled(run) : runUpdate({ ...run, choice });
}

// Each module, on while the config and the detected tools keep it, with the resolver's reason where it leaves one out.
function moduleRows(run: UpdateRun, existing: ExistingConfig | undefined): ModulesReport['modules'] {
  const resolution =
    existing === undefined
      ? { modules: [], dropped: [] }
      : settle(run, detectStack(projectView(run.rootReal)), existing, {
          preset: existing.config.preset,
          ...existing.config.modules,
        }).resolution;
  const on = new Set(resolution.modules.map((kit) => kit.manifest.id));
  const why = new Map(resolution.dropped.map(({ id, reason }) => [id, reason]));
  return [...run.session.catalog.modules.values()].map(({ manifest: { id, description } }) => {
    const reason = why.get(id);
    return { id, on: on.has(id), description, ...(reason === undefined ? {} : { reason }) };
  });
}

function list(run: UpdateRun): number {
  const { say, paint } = run.asking.report;
  const existing = configOf(run);
  const modules = moduleRows(run, existing);
  const width = Math.max(...modules.map(({ id }) => id.length));
  for (const { id, on, description, reason } of modules) {
    const state = on ? paint('green', 'on ') : paint('yellow', 'off');
    const leftOut = reason === undefined ? '' : ` Left out: ${reason}.`;
    say(`  ${state}  ${id.padEnd(width)}  ${description}${leftOut}`);
  }
  if (existing === undefined) say(`Not set up here yet: run ${run.brand.binName} init.`);
  const report: ModulesReport = { reportVersion: 1, command: COMMAND, root: run.root, modules };
  if (run.json) run.session.context.output.stdout(jsonLine(report));
  return 0;
}

async function runModules(session: Session, flags: UpdateFlags, words: readonly string[]): Promise<number> {
  const [action, id] = words;
  if (action === undefined) return list(startUpdate(session, flags, COMMAND));
  if ((action !== 'enable' && action !== 'disable') || id === undefined) {
    refuse(
      'takes enable or disable and one module',
      `run ${COMMAND} to list them, or ${COMMAND} enable <id>`,
    );
  }
  checkId(id, session.catalog);
  return change(startUpdate(session, flags, COMMAND), id, action === 'enable');
}

/**
 * `modules` lists the modules; `modules enable <id>` and `modules disable <id>` change the config's lists and hand
 * over to update, whose plan, questions, backup and report they share.
 */
export const setupModules: CommandSetup = (command, session) => {
  command
    .argument('[action]', 'enable or disable')
    .argument('[id]', 'The module, such as knowledge')
    .option('--dry-run', 'Print the plan and a unified diff, and write nothing')
    .option('--verbose', 'List every file in the plan instead of a summary by folder')
    .addHelpText('after', HELP)
    .action(async (action: string | undefined, id: string | undefined, flags: UpdateFlags) => {
      const words = [action, id].filter((word) => word !== undefined);
      session.finish(await runModules(session, flags, words));
    });
};
