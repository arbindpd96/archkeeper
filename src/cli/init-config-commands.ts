import path from 'node:path';
import type { Brand } from '../core/brand.js';
import { configPath } from '../core/config.js';
import type { ProjectConfig } from '../core/config-schema.js';
import { isLanguageFormatter } from '../core/language-files.js';
import { quotedCommand } from '../core/shown.js';
import { isCommandList, isStringList } from '../core/text.js';
import { sandboxSettingsFile } from './init-sandbox.js';
import { lstatOrUndefined } from './project-files.js';
import { hookRuns, type Planned, type Run, type ShippedFolders } from './run.js';
import type { StopAgreement } from './stop-agreement.js';
import { STOP_CHECK, stopCommand } from './stop-option.js';

const TOOL_FOLDERS = ['node_modules', '.venv'];

/** What says which hooks run project tools once init is done: the modules, the hooks the lock keeps, the config. */
type ToolPlan = Pick<Planned, 'modules' | 'hooksKept' | 'next'>;

const hookNames = (hooks: readonly string[]): string =>
  hooks.map((id) => (id === STOP_CHECK ? 'the stop check' : id)).join(' and ');

/**
 * The modules whose hooks run project tools once init is done: format-on-edit, and the stop check while `checks.stop`
 * names a command, this run's answer included.
 */
export function toolHooks(planned: ToolPlan, brand: Brand): string[] {
  const command = stopCommand(planned.next.config) ?? [];
  const stops = hookRuns(planned, STOP_CHECK, brand) && command.length > 0;
  return [
    ...(hookRuns(planned, 'format-on-edit', brand) ? ['format-on-edit'] : []),
    ...(stops ? [STOP_CHECK] : []),
  ];
}

// A repository that commits its own ruff or prettier has the hooks run that one.
// Where git gives no answer, as in a copy downloaded without .git, each folder that exists counts.
function shippedToolFolders(run: Run): ShippedFolders {
  const tracked = run.session.context.trackedFolders(run.rootReal, TOOL_FOLDERS);
  if (tracked !== undefined) return { folders: [...tracked], tracked: true };
  const present = TOOL_FOLDERS.filter(
    (folder) => lstatOrUndefined(path.join(run.rootReal, folder)) !== undefined,
  );
  return { folders: present, tracked: false };
}

const isEmptyList = (value: unknown): boolean =>
  value === undefined || (Array.isArray(value) && value.length === 0);

// A formatter that comes with a language, such as gofmt, runs from PATH alone, so no folder of the project can hold it.
function runsFromPathOnly(planned: ToolPlan, hooks: readonly string[]): boolean {
  if (hooks.includes(STOP_CHECK)) return false;
  const { formatters, linters, commands } = planned.next.config.options['format-on-edit'] ?? {};
  const isPath = isStringList(formatters) && formatters.length > 0 && formatters.every(isLanguageFormatter);
  return isPath && isEmptyList(linters) && isEmptyList(commands);
}

/**
 * What makes the project tools that the hooks run riskier than the user may know; nothing while no hook runs any.
 * Claude Code's sandbox counts because hooks run outside it.
 */
export function toolRisks(run: Run, planned: ToolPlan): Pick<Planned, 'shipped' | 'sandboxOnIn'> {
  const hooks = toolHooks(planned, run.brand);
  const none = { folders: [], tracked: true };
  if (hooks.length === 0) return { shipped: none, sandboxOnIn: undefined };
  return {
    shipped: runsFromPathOnly(planned, hooks) ? none : shippedToolFolders(run),
    sandboxOnIn: sandboxSettingsFile(run.rootReal, run.session.context.home),
  };
}

/** Whether an earlier run installed a module's hook, which setup never removes. */
export function isInstalled({ hooksKept }: Pick<Planned, 'hooksKept'>, id: string, brand: Brand): boolean {
  return hooksKept.includes(`${brand.hookDir}/${id}.mjs`);
}

// Who put the tools there: the repository, where git tracks them, or anyone, where git cannot say.
function shippedWarning({ folders, tracked }: ShippedFolders, hooks: readonly string[]): string {
  const named = folders.map((folder) => `${folder}/`).join(' and ');
  const runs = hookNames(hooks);
  if (tracked) {
    return `git tracks files in ${named}, so ${runs} would run tools this repository ships rather than ones you installed, without asking; delete those files and install your own unless you trust whoever committed them`;
  }
  const them = folders.length === 1 ? 'that folder' : 'those folders';
  return `git cannot say whether you installed the tools in ${named}, so ${runs} would run whatever is there, without asking; delete ${them} and install your own unless you trust where this project came from`;
}

// A hook the previous lock keeps for a module already left out runs until update removes it, so it gets no flag.
function leaveOut(hooks: readonly string[], modules: readonly string[]): string {
  const flags = hooks.filter((id) => modules.includes(id)).map((id) => `-${id}`);
  return flags.length === 0 ? '' : ` with --parts ${flags.join(',')}`;
}

// Claude Code's sandbox wraps shell commands only, and command hooks run with the user's full access.
// So a tool config or a test that a sandboxed command writes leaves the sandbox at the next edit.
function sandboxWarning(settings: string, hooks: readonly string[], modules: readonly string[]): string {
  const them = hooks.length === 1 ? 'it' : 'them';
  return `Claude Code's sandbox is on in ${settings}, but hooks run outside it with your full access, so ${hookNames(hooks)} would run, unsandboxed, what a sandboxed command writes in this project, such as a tool config, a package in node_modules or a test; leave ${them} out${leaveOut(hooks, modules)} unless you accept that`;
}

function toolWarnings(planned: Planned, brand: Brand): string[] {
  const { shipped, sandboxOnIn } = planned;
  if (shipped.folders.length === 0 && sandboxOnIn === undefined) return [];
  const hooks = toolHooks(planned, brand);
  if (hooks.length === 0) return [];
  return [
    ...(shipped.folders.length > 0 ? [shippedWarning(shipped, hooks)] : []),
    ...(sandboxOnIn === undefined ? [] : [sandboxWarning(sandboxOnIn, hooks, planned.modules)]),
  ];
}

/**
 * The config on disk, for a module whose hook runs once init is done. This run's answers, such as a yes to the stop
 * check, are not on disk yet.
 */
export function onDisk(planned: Planned, module: string, brand: Brand): ProjectConfig | undefined {
  return hookRuns(planned, module, brand) ? planned.existing?.config : undefined;
}

function stopWarnings(planned: Planned, brand: Brand): string[] {
  const stop = stopCommand(onDisk(planned, STOP_CHECK, brand)) ?? [];
  if (stop.length === 0) return [];
  return [
    `checks.stop in ${configPath(brand)} runs ${quotedCommand(stop)} before Claude stops, without asking; remove it unless you trust whoever wrote it`,
  ];
}

/**
 * Warnings for what the kit's hooks would run without asking and the user never chose (ADR-0015).
 * Only the config on disk counts: whoever wrote it, such as the author of a cloned repository, chose its commands.
 */
export function configCommandWarnings(planned: Planned, brand: Brand): string[] {
  const config = configPath(brand);
  const extra = onDisk(planned, 'format-on-edit', brand)?.options['format-on-edit']?.commands;
  const commands = isCommandList(extra) ? extra : [];
  const warnings = stopWarnings(planned, brand);
  if (commands.length > 0) {
    warnings.push(
      `commands in ${config} run ${commands.map(quotedCommand).join(', ')} after each edit Claude makes, without asking; remove them unless you trust whoever wrote them`,
    );
  }
  return [...warnings, ...toolWarnings(planned, brand)];
}

/**
 * The {@link configCommandWarnings} a plan prints, but for what `agreementWarnings` or a question says instead.
 * A hook that is installed already keeps its warning beside the question, since a no leaves it running.
 */
export function shownCommandWarnings(
  planned: Planned,
  brand: Brand,
  agreement: StopAgreement | undefined,
  asks: boolean,
): string[] {
  const stop = stopWarnings(planned, brand);
  const waits = agreement !== undefined && !agreement.agreed;
  const runsAlready = toolHooks(planned, brand).some((id) => isInstalled(planned, id, brand));
  if (asks && !runsAlready) return waits ? [] : stop;
  return configCommandWarnings(planned, brand).filter((warning) => !waits || !stop.includes(warning));
}
