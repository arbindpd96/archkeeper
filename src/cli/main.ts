import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { Command, CommanderError, Help } from 'commander';
import { BRAND } from '../core/brand.js';
import { ArchkeeperError } from '../core/errors.js';
import type { Catalog } from '../core/loader.js';
import { escapeUnprintable } from '../core/text.js';
import { COMMANDS } from './commands.js';
import { claudePlugins } from './compose-install.js';
import type { CliContext, CommandSetup, GlobalFlags, PackageInfo, Session } from './context.js';
import { setupDoctor } from './doctor.js';
import { programsFor } from './doctor-programs.js';
import { setupFix } from './fix.js';
import { gitState, ignoredBy, trackedFiles, trackedFolders } from './git-state.js';
import { setupInit } from './init.js';
import { setupInspect } from './inspect.js';
import { packageRoot, readKit } from './kit.js';
import { setupModules } from './modules.js';
import { PROCESS_OUTPUT, printError, styled } from './output.js';
import { CLACK_PROMPTER } from './prompts.js';
import { specKitFor } from './spec-kit.js';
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

/** Whether the environment says it is CI, as most CI services set `CI`; `false` and `0` say it is not. */
export function inCi(env: NodeJS.ProcessEnv): boolean {
  const ci = env.CI?.trim().toLowerCase();
  return ci !== undefined && ci !== '' && ci !== 'false' && ci !== '0';
}

function defaultContext(): CliContext {
  return {
    output: PROCESS_OUTPUT,
    readInfo: readPackageInfo,
    loadKit: readKit,
    brand: BRAND,
    cwd: process.cwd(),
    home: homedir(),
    // Without a terminal at stdin a question ends as cancelled, so prompts need both ends.
    interactive: process.stdin.isTTY && process.stdout.isTTY && !inCi(process.env),
    prompter: CLACK_PROMPTER,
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

function loadInstall(context: CliContext): { info: PackageInfo; catalog: Catalog } | undefined {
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

/** Runs the CLI with the given arguments and returns the process exit code, one of {@link EXIT_CODES}. */
export async function main(args: readonly string[], overrides: Partial<CliContext> = {}): Promise<number> {
  const context: CliContext = { ...defaultContext(), ...overrides };
  const loaded = loadInstall(context);
  if (loaded === undefined) return 1;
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
    await program.parseAsync(args.length === 0 ? ['--help'] : [...args], { from: 'user' });
    return exitCode;
  } catch (error) {
    if (error instanceof CommanderError) return error.exitCode === 0 ? 0 : 1;
    printError(context.output, error, session.flags().debug === true);
    return 1;
  }
}
