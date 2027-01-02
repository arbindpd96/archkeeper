import { WORDS } from '../core/command-words.js';
import type { ProjectConfig } from '../core/config-schema.js';
import { UsageError } from '../core/errors.js';
import { GUARDS } from '../core/relaxed-rules.js';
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
  return { interactive, yes, json, prompter: context.prompter, report: reporterFor(context, { json }) };
}

/** The words of the two answers to a question. */
export interface YesOrNo {
  readonly yes: string;
  readonly no: string;
}

/** Asks a question with two answers in words of its own, the one that is picked first; undefined after a cancel. */
export async function chosen(
  { prompter }: Pick<Asking, 'prompter'>,
  question: string,
  words: YesOrNo,
  picked: keyof YesOrNo = 'no',
): Promise<boolean | undefined> {
  const order = picked === 'no' ? (['no', 'yes'] as const) : (['yes', 'no'] as const);
  const answer = await prompter.select(
    question,
    order.map((value) => ({ value, label: words[value] })),
    picked,
  );
  return answer === undefined ? undefined : answer === 'yes';
}

const GIT_PROBLEMS: Readonly<Record<Exclude<GitState, 'clean'>, readonly [problem: string, fix: string]>> = {
  dirty: [
    `has uncommitted changes, so git cannot tell them apart from what ${WORDS.setup} changes`,
    'commit or stash your changes first',
  ],
  'not-a-repo': [
    `is not a git repository, so git cannot show or undo what ${WORDS.setup} changes`,
    'run git init and commit first',
  ],
  ignored: [
    `is ignored by its git repository, so git cannot show or undo what ${WORDS.setup} changes`,
    'stop ignoring it and commit it first',
  ],
  unknown: [
    `could not be checked with git, so ${WORDS.setup} cannot tell whether git can undo its changes`,
    'check that git is installed and works here',
  ],
  filters: [
    `has a repository whose own config sets a filter program or a partial clone's promisor remote, which git status could run or fetch from, so ${WORDS.setup} did not ask git`,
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
 * Warns when the project is not a clean git repository and asks whether to go on; `--yes` goes on.
 * Without a terminal the run stops and names the flag to pass.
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

/** The guard modules a config leaves out in `modules.remove`, which turns them off for everyone who runs init. */
export function guardsLeftOut(config: ProjectConfig): string[] {
  return config.modules.remove.filter((id) => id === GUARDS);
}

/**
 * Asks on a terminal whether to go on without the guard modules that are left out.
 * Any other run goes on: the plan has warned already, and it needs `--yes` to write anyway.
 */
export async function goOnWithoutGuards(asking: Asking, guards: readonly string[]): Promise<boolean> {
  if (guards.length === 0 || !asking.interactive) return true;
  return (await asking.prompter.confirm(`Continue without ${guards.join(', ')}?`, false)) === true;
}

/** Asks for a yes before `command` writes; without a terminal, --yes is that yes, and its absence is an error. */
export async function confirmApply(asking: Asking, command: string = WORDS.setup): Promise<boolean> {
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
