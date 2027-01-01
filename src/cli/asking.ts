import type { ProjectConfig } from '../core/config-schema.js';
import { UsageError } from '../core/errors.js';
import type { Session } from './context.js';
import type { GitState } from './git-state.js';
import type { Prompter } from './prompts.js';
import { type Reporter, reporterFor } from './reporter.js';

/** What init needs to ask a question or decide without one. */
export interface Asking {
  /** Prompts may run: a terminal, no CI, no --yes and no --json. */
  readonly interactive: boolean;
  readonly yes: boolean;
  /** --json is set, which runs without questions even on a terminal. */
  readonly json: boolean;
  readonly prompter: Prompter;
  readonly report: Reporter;
}

/** How the global flags and the terminal let a run ask, and where it reports. */
export function askingOf({ context, flags }: Session): Asking {
  const { json = false, yes = false } = flags();
  const interactive = context.interactive && !yes && !json;
  return { interactive, yes, json, prompter: context.prompter, report: reporterFor(context.output, json) };
}

const GIT_PROBLEMS: Readonly<Record<Exclude<GitState, 'clean'>, readonly [problem: string, fix: string]>> = {
  dirty: [
    'has uncommitted changes, so git cannot tell them apart from what init changes',
    'commit or stash your changes first',
  ],
  'not-a-repo': [
    'is not a git repository, so git cannot show or undo what init changes',
    'run git init and commit first',
  ],
  ignored: [
    'is ignored by its git repository, so git cannot show or undo what init changes',
    'stop ignoring it and commit it first',
  ],
  unknown: [
    'could not be checked with git, so init cannot tell whether git can undo its changes',
    'check that git is installed and works here',
  ],
  filters: [
    "has a repository whose own config sets a filter program or a partial clone's promisor remote, which git status could run or fetch from, so init did not ask git",
    'check the filter and remote entries in its .git/config',
  ],
};

/** What is wrong with a git state other than clean, as it follows the project's path in a warning. */
export function gitProblem(state: Exclude<GitState, 'clean'>): string {
  return GIT_PROBLEMS[state][0];
}

/** What to do about a git state other than clean, as init's git warning says, such as `run git init and commit first`. */
export function gitFix(state: Exclude<GitState, 'clean'>): string {
  return GIT_PROBLEMS[state][1];
}

const GIT_FOR_BEGINNERS =
  'To be able to undo any change, answer No, run git init here, commit any files you have, and start again.';

/**
 * Warns when the project is not a clean git repository and asks whether to go on (#27); a `guided` run without a
 * repository first says in one sentence how to get one. --yes goes on; without a terminal the run stops with the flag
 * to pass. Init keeps a backup of every file it changes either way.
 */
export async function goOnWithoutGit(
  asking: Asking,
  state: GitState,
  root: string,
  guided = false,
): Promise<boolean> {
  if (state === 'clean') return true;
  const [problem, fix] = GIT_PROBLEMS[state];
  if (!asking.yes && !asking.interactive) {
    throw new UsageError({
      file: root,
      location: '',
      problem,
      hint: `${fix}, or pass --yes to go on anyway`,
    });
  }
  asking.report.warn(`${root} ${problem}.`);
  if (asking.yes) return true;
  if (guided && state === 'not-a-repo') asking.report.say(GIT_FOR_BEGINNERS);
  return (await asking.prompter.confirm('Continue anyway?', false)) === true;
}

/** Modules whose hooks and deny rules guard against dangerous commands and leaked secrets. */
const GUARD_MODULES: readonly string[] = ['safety'];

/** The guard modules a config leaves out in `modules.remove`, which turns them off for everyone who runs init. */
export function guardsLeftOut(config: ProjectConfig): string[] {
  return config.modules.remove.filter((id) => GUARD_MODULES.includes(id));
}

/**
 * Asks whether to go on without the guard modules the config or --modules leaves out (#27), defaulting to no; the
 * plan has warned already, and only a terminal asks, since a scripted run needs --yes to write anyway.
 */
export async function goOnWithoutGuards(asking: Asking, guards: readonly string[]): Promise<boolean> {
  if (guards.length === 0 || !asking.interactive) return true;
  return (await asking.prompter.confirm(`Continue without ${guards.join(', ')}?`, false)) === true;
}

/** Asks for a yes before `command` writes (#27); without a terminal, --yes is that yes, and its absence is an error. */
export async function confirmApply(asking: Asking, command = 'init'): Promise<boolean> {
  if (asking.yes) return true;
  if (!asking.interactive) {
    throw new UsageError({
      file: command,
      location: '',
      problem: asking.json
        ? 'needs a yes to write, and --json runs without questions'
        : 'needs a yes to write, and there is no terminal to ask on',
      hint: 'pass --yes to apply the plan, or --dry-run to see it without writing',
    });
  }
  return (await asking.prompter.confirm('Apply this plan?', true)) === true;
}
