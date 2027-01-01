import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { Command, CommanderError, Help } from 'commander';
import { BRAND } from '../core/brand.js';
import { ArchkeeperError } from '../core/errors.js';
import { escapeUnprintable } from '../core/text.js';
import { COMMANDS } from './commands.js';
import { claudePlugins } from './compose-install.js';
import type { CliContext, CommandSetup, GlobalFlags, PackageInfo, Session } from './context.js';
import { setupDoctor } from './doctor.js';
import { programsFor } from './doctor-programs.js';
import { setupFix } from './fix.js';
import { gitState, ignoredBy, trackedFiles, trackedFolders } from './git-state.js';
import { shortHelp } from './help.js';
import { setupInit } from './init.js';
import { setupInspect } from './inspect.js';
import { packageRoot, readKit } from './kit.js';
import { questionsIn } from './look/questions.js';
import { inCi, terminalOf } from './look/terminal.js';
import { themeFor } from './look/theme.js';
import { setupModules } from './modules.js';
import { PROCESS_OUTPUT, printError, styled } from './output.js';
import { specKitFor } from './spec-kit.js';
import { startScreen } from './start.js';
import { reasonOf } from './thrown.js';
import { setupTokens } from './tokens.js';
import { setupUninstall } from './uninstall.js';
import { setupUpdate } from './update.js';

export type { PackageInfo } from './context.js';
export { type CliOutput, outliveClosedPipes } from './output.js';

/** The options and action of each command in the registry, by name. */
const SETUPS: ReadonlyMap<string, CommandSetup> = new Map([
  ['setup', setupInit],
  ['update', setupUpdate],
  ['remove', setupUninstall],
  ['check', setupDoctor],
  ['fix', setupFix],
  ['scan', setupInspect],
  ['parts', setupModules],
  ['design', setupTokens],
]);

// Every run registers every command, so a registry entry without a setup fails the first test that runs main.
function setupOf(name: string): CommandSetup {
  const setup = SETUPS.get(name);
  if (setup === undefined) {
    throw new Error(`src/cli/commands.ts lists "${name}", but src/cli/main.ts has no setup for it.`);
  }
  return setup;
}

/** The exit codes every command shares, printed in --help. */
export const EXIT_CODES =
  "Exit codes: 0 done, 1 error or cancelled, 2 done with something to review; a command's --help says what.";

/** Reads the nearest package.json above `fromUrl`, which is the package root both in src/ and in dist/. */
export function readPackageInfo(fromUrl: string = import.meta.url): PackageInfo {
  const directory = packageRoot(fromUrl);
  const manifest: unknown = JSON.parse(readFileSync(path.join(directory, 'package.json'), 'utf8'));
  const { version, description } = (manifest ?? {}) as Partial<Record<keyof PackageInfo, unknown>>;
  if (typeof version !== 'string' || typeof description !== 'string') {
    throw new Error(
      `${directory}/package.json needs a string "version" and "description". Reinstall the package.`,
    );
  }
  return { version, description };
}

function defaultContext(): CliContext {
  const terminal = terminalOf(process.stdout);
  return {
    output: PROCESS_OUTPUT,
    readInfo: readPackageInfo,
    loadKit: readKit,
    brand: BRAND,
    cwd: process.cwd(),
    home: homedir(),
    terminal,
    // Without a terminal at stdin a question ends as cancelled, so prompts need both ends.
    interactive: process.stdin.isTTY && process.stdout.isTTY && !inCi(process.env),
    prompter: questionsIn(themeFor(terminal)),
    gitState,
    ignoredBy,
    trackedFiles,
    trackedFolders,
    programsFor,
    pluginsFor: claudePlugins,
    specKitFor,
  };
}

// Reinstalling is the fix for a damaged kit file, so the error's own Try line would offer a second one.
function damageOf(error: unknown): string {
  if (!(error instanceof ArchkeeperError)) return reasonOf(error);
  const [problem = error.message] = error.message.split('\n');
  return problem;
}

/** What every run reads from the installed package. */
type Install = Pick<Session, 'info' | 'catalog'>;

function loadInstall(context: CliContext): Install | undefined {
  try {
    // Every run validates the shipped modules, so a damaged install fails before any command runs.
    return { info: context.readInfo(), catalog: context.loadKit() };
  } catch (error) {
    const { brand, output } = context;
    output.stderr(
      `${escapeUnprintable(damageOf(error))}\nThe ${brand.displayName} install looks damaged. Reinstall it and try again.\n`,
    );
    return undefined;
  }
}

// Commander writes `setup|init` for a command with a second name, and an old name works without being shown.
function withoutOldName(text: string, command: Command): string {
  return text.replace(`|${command.aliases()[0] ?? ''}`, '');
}

function helpSettings(): Partial<Help> {
  const help = new Help();
  return {
    showGlobalOptions: true,
    subcommandTerm: (command) => withoutOldName(help.subcommandTerm(command), command),
    commandUsage: (command) => withoutOldName(help.commandUsage(command), command),
  };
}

function programOf(context: CliContext, info: PackageInfo): Command {
  const { brand, output } = context;
  return new Command(brand.binName)
    .description(info.description)
    .version(info.version, '-v, --version', 'Print the version')
    .helpOption('-h, --help', 'Print this help')
    .helpCommand(false)
    .option('-C, --cwd <dir>', 'Run in <dir> instead of the current folder')
    .option('-y, --yes', 'Answer yes to every question, so nothing prompts')
    .option('--json', 'Print the result as JSON and run without prompts')
    .option('--debug', 'Print the stack trace of an error')
    .showHelpAfterError(`Try: ${brand.binName} --help`)
    .configureHelp(helpSettings())
    .exitOverride()
    .configureOutput({
      writeOut: (text) => {
        output.stdout(text);
      },
      writeErr: (text) => {
        output.stderr(text);
      },
      outputError: (text, write) => {
        write(`${styled(output, 'red', escapeUnprintable(text.trimEnd()), 'stderr')}\n`);
      },
    })
    .addHelpText('afterAll', `\n${EXIT_CODES}\n\n${brand.disclaimer}\n`);
}

const HELP_FLAGS = ['-h', '--help'];

/** What the arguments ask for: the start screen, the short help, or the command line to run. */
function requestOf(program: Command, args: readonly string[]): 'start' | 'help' | readonly string[] {
  const { operands, unknown } = program.parseOptions([...args]);
  const [command, about] = operands;
  if (command === 'help') {
    if (about === undefined) return 'help';
    return about === 'all' ? ['--help'] : [about, '--help'];
  }
  if (command !== undefined) return args;
  if (unknown.length === 0) return 'start';
  return unknown.every((flag) => HELP_FLAGS.includes(flag)) ? 'help' : args;
}

// A script gets the whole help, as it always has: only a person at a terminal is asked or gets the short one.
function isScripted({ context, flags }: Session): boolean {
  const { json, yes } = flags();
  const { isScreen, env } = context.terminal;
  return json === true || yes === true || !isScreen || inCi(env);
}

// Returns the command line that the person chose, or the exit code.
async function show(screen: 'start' | 'help', session: Session): Promise<number | readonly string[]> {
  const { interactive, terminal, output, brand } = session.context;
  // A dumb terminal cannot move its cursor, so no menu can be drawn there.
  if (screen === 'start' && interactive && terminal.env.TERM !== 'dumb') return startScreen(session);
  output.stdout(shortHelp(themeFor(terminal), brand));
  return 0;
}

/**
 * Runs the CLI with the given arguments and returns the process exit code, one of {@link EXIT_CODES}. Without a command
 * it opens the start screen on a terminal and prints the help anywhere else.
 */
export async function main(args: readonly string[], overrides: Partial<CliContext> = {}): Promise<number> {
  const context: CliContext = { ...defaultContext(), ...overrides };
  const loaded = loadInstall(context);
  return loaded === undefined ? 1 : run(args, context, loaded);
}

async function run(args: readonly string[], context: CliContext, loaded: Install): Promise<number> {
  const program = programOf(context, loaded.info);
  let exitCode = 0;
  const session: Session = {
    context,
    ...loaded,
    flags: () => program.opts<GlobalFlags>(),
    finish: (code) => {
      exitCode = code;
    },
  };
  for (const { name, was = [], summary } of COMMANDS) {
    setupOf(name)(program.command(name).aliases(was).description(summary), session);
  }
  try {
    const request = requestOf(program, args);
    if (typeof request === 'string' && !isScripted(session)) {
      const next = await show(request, session);
      return typeof next === 'number' ? next : await run(next, context, loaded);
    }
    await program.parseAsync(typeof request === 'string' ? ['--help'] : [...request], { from: 'user' });
    return exitCode;
  } catch (error) {
    if (error instanceof CommanderError) return error.exitCode === 0 ? 0 : 1;
    printError(context.output, error, session.flags().debug === true);
    return 1;
  }
}
