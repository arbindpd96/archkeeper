import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import type { ComposeTool } from '../core/compose-schema.js';
import { isRecord } from '../core/text.js';
import { trustedPath } from '../hooks/runtime/git.js';
import { realOrUndefined } from '../hooks/runtime/project.js';
import { findProgram, runProgram } from '../hooks/runtime/tools.js';
import { outerRepository } from './doctor-repository.js';
import type { InitRun, Planned } from './init-run.js';
import { readFileBytes } from './project-files.js';

const PLUGIN = 'superpowers@claude-plugins-official';
/** What a yes runs, fixed here: test/compose-install.test.ts holds it equal to the command init shows. */
const INSTALL = ['plugin', 'install', PLUGIN, '--scope', 'project'] as const;
/** Claude Code gives a clone 2 minutes, and an install may need the marketplace's and the plugin's. */
const TIMEOUT_MS = 240_000;
const RECORD_BYTES = 5_000_000;
const MAX_REASON = 200;
const UNFINISHED =
  'claude did not finish in time, and what it started may still be running: check `claude plugin list` first';

/** How the offer to install Superpowers ended: `printed` leaves the command to the user, after a no or unasked. */
export type InstallOutcome = 'installed' | 'already-installed' | 'failed' | 'printed';

/** What init asks of Claude Code's plugins, injected so that no test starts the real `claude` or reads its records. */
export interface ClaudePlugins {
  /** Whether Claude Code's own record has Superpowers for this project or for the user; starts nothing. */
  readonly hasSuperpowers: () => boolean;
  /** Runs the one install command: undefined when it worked, else why it did not, as one line. */
  readonly installSuperpowers: () => string | undefined;
}

function coversProject(install: unknown, rootReal: string): boolean {
  if (!isRecord(install)) return false;
  const { scope, projectPath } = install;
  if (scope === 'user' || scope === 'managed') return true;
  return typeof projectPath === 'string' && realOrUndefined(projectPath) === rootReal;
}

// An empty variable counts as unset: joined into a path it would name the current folder, where a project could plant
// a record of its own.
function pluginsFolder(home: string): string {
  const { CLAUDE_CODE_PLUGIN_CACHE_DIR: plugins = '', CLAUDE_CONFIG_DIR: config = '' } = process.env;
  if (plugins !== '') return plugins;
  return path.join(config === '' ? path.join(home, '.claude') : config, 'plugins');
}

// The record's shape is Claude Code's own and may change: whatever does not read as an install counts as none, and
// `claude plugin install` itself then says that the plugin is there and exits 0.
function isRecorded(rootReal: string, home: string): boolean {
  try {
    const bytes = readFileBytes(path.join(pluginsFolder(home), 'installed_plugins.json'), RECORD_BYTES);
    const record: unknown = JSON.parse(bytes?.toString('utf8') ?? 'null');
    const installs = isRecord(record) && isRecord(record.plugins) ? record.plugins[PLUGIN] : undefined;
    return Array.isArray(installs) && installs.some((install) => coversProject(install, rootReal));
  } catch {
    return false;
  }
}

/** The last line a program printed, without colours or control characters, and at most 200 characters of it. */
function lastLine(text: string): string {
  const lines = stripVTControlCharacters(text).split(/[\r\n]+/);
  return (lines.findLast((line) => line.trim() !== '') ?? '').trim().slice(0, MAX_REASON);
}

function install(rootReal: string, timeoutMs: number): string | undefined {
  const repository = outerRepository(rootReal) ?? rootReal;
  const folders = trustedPath(repository);
  const claude = findProgram('claude', repository, folders);
  if (claude === undefined) return 'no claude program was found on PATH outside this project';
  const env = { ...process.env, PATH: folders, NO_COLOR: '1', DISABLE_AUTOUPDATER: '1' };
  const ran = runProgram(claude, INSTALL, { cwd: rootReal, env, timeoutMs });
  if (ran.status === 0) return undefined;
  // Only a program that never started has no output at all; one stopped at the limit may leave a git clone running.
  if (typeof (ran.stdout as unknown) !== 'string') return 'claude could not start';
  if (ran.status === null) return UNFINISHED;
  return lastLine(ran.stderr) || lastLine(ran.stdout) || `claude ended with exit code ${String(ran.status)}`;
}

/**
 * Claude Code's plugins for one project. The install starts the `claude` that PATH holds outside the project, its
 * repository and every `node_modules`, with fixed arguments, no shell, no input and a time limit. It runs in the
 * project, since `--scope project` means the current folder.
 */
export function claudePlugins(rootReal: string, home: string, timeoutMs = TIMEOUT_MS): ClaudePlugins {
  return {
    hasSuperpowers: () => isRecorded(rootReal, home),
    installSuperpowers: () => install(rootReal, timeoutMs),
  };
}

/** The plan's line for `--install-superpowers`, so that the download is named before the yes and in a dry run. */
export function installPlanLine({ name, knownGood }: ComposeTool): string {
  return (
    `${name}: installed after the files are written, unless you have it already. It is downloaded, and its version ` +
    `may differ from the last one checked, ${knownGood.version}.`
  );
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
