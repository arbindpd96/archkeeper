import type { Command } from 'commander';
import type { Brand } from '../core/brand.js';
import type { Catalog } from '../core/loader.js';
import type { ClaudePlugins } from './compose-install.js';
import type { Programs } from './doctor-programs.js';
import type { GitState, IgnoredBy } from './git-state.js';
import type { Terminal } from './look/terminal.js';
import type { CliOutput } from './output.js';
import type { Prompter } from './prompts.js';
import type { SpecKit } from './spec-kit.js';

/** The fields the CLI reads from its own package.json. */
export interface PackageInfo {
  readonly version: string;
  readonly description: string;
}

/** Everything the CLI takes from its surroundings, so a test can run it without the process or the package. */
export interface CliContext {
  readonly output: CliOutput;
  /** What is known about the terminal that `output` prints to, which decides how a screen looks. */
  readonly terminal: Terminal;
  /** What is known about the terminal that errors go to; without it they print plain. */
  readonly errors?: Terminal;
  readonly readInfo: () => PackageInfo;
  readonly loadKit: () => Catalog;
  readonly brand: Brand;
  /** The folder the CLI started in, which `--cwd` is relative to. */
  readonly cwd: string;
  /** The user's home folder, which init refuses as a project. */
  readonly home: string;
  /** Whether prompts can run: stdin and stdout are terminals and no CI is detected. */
  readonly interactive: boolean;
  readonly prompter: Prompter;
  readonly gitState: (root: string) => GitState;
  /** Whose rule makes git ignore a file of a project folder, or undefined when none does or git gives no answer. */
  readonly ignoredBy: (root: string, file: string) => IgnoredBy | undefined;
  /** The files git tracks in a project folder, relative to it, or undefined when git gives no list. */
  readonly trackedFiles: (root: string) => readonly string[] | undefined;
  /** Which of these folders of a project folder hold a file git tracks, or undefined when git gives no answer. */
  readonly trackedFolders: (root: string, folders: readonly string[]) => readonly string[] | undefined;
  /** The programs doctor starts besides git for a project, so that no test starts the real `claude`. */
  readonly programsFor: (rootReal: string) => Programs;
  /** Claude Code's plugins for a project, so that no test installs one. */
  readonly pluginsFor: (rootReal: string, home: string) => ClaudePlugins;
  /** Spec Kit for a project, so that no test starts the real `uv` or `specify`. */
  readonly specKitFor: (rootReal: string, home: string) => SpecKit;
}

/** Whether an agent started this shell, by the mark Claude Code sets in those it starts (ADR-0019). */
export function isAgentShell(): boolean {
  return (process.env.CLAUDECODE ?? '') !== '';
}

/** The global flags of every command. */
export interface GlobalFlags {
  readonly cwd?: string;
  readonly json?: boolean;
  readonly yes?: boolean;
  readonly debug?: boolean;
}

/** What a command's action runs with: the context, the kit that loaded, the global flags and its exit code. */
export interface Session {
  readonly context: CliContext;
  readonly info: PackageInfo;
  readonly catalog: Catalog;
  readonly flags: () => GlobalFlags;
  /** Records the exit code the command finished with: 0 done, 1 error, 2 done with sidecars to review. */
  readonly finish: (code: number) => void;
}

/** Adds a registry command's options and action to its commander command. */
export type CommandSetup = (command: Command, session: Session) => void;
