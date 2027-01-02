import path from 'node:path';
import type { ComposeTool } from '../core/compose-schema.js';
import { configPath } from '../core/config.js';
import { isTrueAt } from '../core/json.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { isRecord } from '../core/text.js';
import { compareVersions, SEMVER } from '../core/version.js';
import { realOrUndefined } from '../system/project.js';
import { type InstallOutcome, startProgram } from './compose-program.js';
import type { InitRun } from './init-run.js';
import { readFileBytes, settingsTextThroughLinks } from './project-files.js';
import type { Planned, Run } from './run.js';
import type { Said } from './screen.js';

const PLUGIN = 'superpowers@claude-plugins-official';
/** What a yes runs, fixed here: test/compose-install.test.ts holds it equal to the command init shows. */
const INSTALL = ['plugin', 'install', PLUGIN, '--scope', 'project'] as const;
/** Claude Code gives a clone 2 minutes, and an install may need the marketplace's and the plugin's. */
const TIMEOUT_MS = 240_000;
const RECORD_BYTES = 5_000_000;
const SCOPES = ['user', 'project', 'local', 'managed'] as const;

/** An install Claude Code recorded: its scope, `project` when the record names none known, and a version it can read. */
interface InstalledPlugin {
  readonly scope: string;
  readonly version: string | undefined;
}

/** What init asks of Claude Code's plugins, injected so that no test starts the real `claude` or reads its records. */
export interface ClaudePlugins {
  /** Whether Claude Code's own record has Superpowers for this project or for the user; starts nothing. */
  readonly hasSuperpowers: () => boolean;
  /**
   * The newest install of `<plugin>@<marketplace>` in that record, on or off; one that cannot be read has none.
   * With `counts`, only among the installs of the scopes it accepts.
   */
  readonly installed: (id: string, counts?: (scope: string) => boolean) => InstalledPlugin | undefined;
  /** Runs the one install command: undefined when it worked, else why it did not, as one line. */
  readonly installSuperpowers: () => string | undefined;
}

function coversProject(install: unknown, rootReal: string): boolean {
  if (!isRecord(install)) return false;
  const { scope, projectPath } = install;
  if (scope === 'user' || scope === 'managed') return true;
  return typeof projectPath === 'string' && realOrUndefined(projectPath) === rootReal;
}

// An empty variable counts as unset.
// Joined into a path it would name the current folder, where a project could plant a record of its own.
function pluginsFolder(home: string): string {
  const { CLAUDE_CODE_PLUGIN_CACHE_DIR: plugins = '', CLAUDE_CONFIG_DIR: config = '' } = process.env;
  if (plugins !== '') return plugins;
  return path.join(config === '' ? path.join(home, '.claude') : config, 'plugins');
}

// The record's shape is Claude Code's own and may change, so whatever does not read as an install counts as none.
// The install command itself then says that the plugin is there and exits with 0.
function recordedInstalls(plugin: string, rootReal: string, home: string): unknown[] {
  try {
    const bytes = readFileBytes(path.join(pluginsFolder(home), 'installed_plugins.json'), RECORD_BYTES);
    const record: unknown = JSON.parse(bytes?.toString('utf8') ?? 'null');
    const installs = isRecord(record) && isRecord(record.plugins) ? record.plugins[plugin] : undefined;
    return Array.isArray(installs) ? installs.filter((install) => coversProject(install, rootReal)) : [];
  } catch {
    return [];
  }
}

function installOf(install: unknown): InstalledPlugin {
  const { scope, version } = isRecord(install) ? install : {};
  return {
    scope: SCOPES.find((one) => one === scope) ?? 'project',
    version: typeof version === 'string' && SEMVER.test(version) ? version : undefined,
  };
}

// Of several scopes, the newest version stands for all, so that only a machine with nothing newer is told to update.
function newestInstall(installs: readonly InstalledPlugin[]): InstalledPlugin | undefined {
  const [first, ...others] = installs;
  if (first === undefined) return undefined;
  return others.reduce((newest, one) => {
    if (newest.version === undefined || one.version === undefined) return { ...newest, version: undefined };
    return compareVersions(one.version, newest.version) > 0 ? one : newest;
  }, first);
}

function installPlugin(rootReal: string, timeoutMs: number): string | undefined {
  const env = { DISABLE_AUTOUPDATER: '1' };
  const ran = startProgram('claude', INSTALL, { rootReal, cwd: rootReal, timeoutMs, env });
  if (!('kind' in ran)) return undefined;
  return ran.kind === 'unfinished' ? `${ran.reason}: check \`claude plugin list\` first` : ran.reason;
}

/**
 * Claude Code's plugins for one project, through the `claude` that PATH holds outside the project.
 * The install runs in the project, since `--scope project` means the current folder.
 */
export function claudePlugins(rootReal: string, home: string, timeoutMs = TIMEOUT_MS): ClaudePlugins {
  return {
    hasSuperpowers: () => recordedInstalls(PLUGIN, rootReal, home).length > 0,
    installed: (id, counts = () => true) => {
      const installs = recordedInstalls(id, rootReal, home).map(installOf);
      return newestInstall(installs.filter(({ scope }) => counts(scope)));
    },
    installSuperpowers: () => installPlugin(rootReal, timeoutMs),
  };
}

/** The plan's line for `--install-superpowers`, so that the download is named before the yes and in a dry run. */
export function installPlanLine({ name, knownGood }: ComposeTool): string {
  return (
    `${name}: installed after the files are written, unless you have it already. It is downloaded, and its version ` +
    `may differ from the last one checked, ${knownGood.version}.`
  );
}

/**
 * The line in uninstall's plan about a Superpowers entry in the settings, which is Claude Code's and stays.
 * It names `disable`, since `claude plugin uninstall` fails for a teammate who never installed the plugin.
 */
export function superpowersStays({ rootReal, brand }: Pick<Run, 'rootReal' | 'brand'>): Said | undefined {
  const holds = (file: string, ...keys: readonly string[]): boolean =>
    isTrueAt(settingsTextThroughLinks(path.join(rootReal, file)), ...keys);
  const isOn =
    holds(configPath(brand), 'compose', 'superpowers') && holds(SETTINGS_FILE, 'enabledPlugins', PLUGIN);
  if (!isOn) return undefined;
  const disable = `claude plugin disable ${PLUGIN} --scope project`;
  const text =
    `Superpowers stays on in ${SETTINGS_FILE}. To turn it off for everyone in this project, run ` +
    `"${disable}", then commit that file.`;
  return { text, run: [disable] };
}

function question({ name, repository, commands, knownGood }: ComposeTool): string {
  return (
    `Install ${name} now? This runs: ${commands.join(' && ')}. It downloads the plugin (${repository} on GitHub, ` +
    "from Anthropic's plugin marketplace), whose hooks and skills then run in Claude Code, and turns it on in " +
    `.claude/settings.json. The version may differ from the last one checked, ${knownGood.version}`
  );
}

// `--install-superpowers` is a yes of its own. Otherwise only a terminal asks, and only in the run that chose
// Superpowers: a choice someone committed in the config never leads to the question.
async function mayInstall(run: InitRun, tool: ComposeTool, chosenNow: boolean): Promise<boolean> {
  if (run.flags.installSuperpowers === true) return true;
  if (!run.asking.interactive || !chosenNow) return false;
  return (await run.asking.prompter.confirm(question(tool), false)) === true;
}

/**
 * Offers to install Superpowers once init has written its files (ADR-0008, ADR-0018), and does so only after a yes or
 * `--install-superpowers`. A failure is one warning with the command to run by hand, never an error. Undefined when the
 * config does not compose with it, or when this run neither chose it nor changed anything.
 */
export async function offerSuperpowers(
  run: InitRun,
  planned: Planned,
  changed: boolean,
): Promise<InstallOutcome | undefined> {
  const { flags, session, asking } = run;
  const chosenNow = flags.with !== undefined || planned.existing?.raw.compose === undefined;
  const asked = chosenNow || flags.installSuperpowers === true;
  if (!planned.next.config.compose.superpowers || !(asked || changed)) return undefined;
  const tool = session.catalog.compose.superpowers;
  const plugins = session.context.pluginsFor(run.rootReal, session.context.home);
  if (plugins.hasSuperpowers()) {
    asking.report.say(`${tool.name} is already installed.`);
    return 'already-installed';
  }
  if (!(await mayInstall(run, tool, chosenNow))) return 'printed';
  asking.report.say(`Installing ${tool.name}; this may take a minute.`);
  const problem = plugins.installSuperpowers();
  if (problem === undefined) {
    asking.report.say(`${tool.name} is installed. Restart Claude Code to load it.`);
    return 'installed';
  }
  asking.report.warn(
    `Installing ${tool.name} failed (${problem}). To add it, run: ${tool.commands.join(' && ')}`,
  );
  return 'failed';
}
