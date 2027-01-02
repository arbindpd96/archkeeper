import budgets from '../../budgets.json' with { type: 'json' };
import { WORDS } from '../core/command-words.js';
import type { Catalog } from '../core/loader.js';
import { RELAXED } from '../core/relaxed-rules.js';
import {
  type Asking,
  chosen,
  confirmApply,
  GIT_FOR_BEGINNERS,
  gitProblem,
  goOnWithoutGuards,
  guardsLeftOut,
  warnWithoutGit,
} from './asking.js';
import { CANCELLED, type Cancelled } from './cancelled.js';
import type { GitState } from './git-state.js';
import type { InitPlanned, InitRun } from './init-run.js';
import { leftBySpecKit, type SpecKitCancelled } from './init-spec-kit.js';
import { badge } from './look/blocks.js';
import { fold, toned } from './look/lines.js';
import type { Theme } from './look/theme.js';
import { goOnWithChecks } from './relaxed-checks.js';
import type { Planned } from './run.js';
import { agreesToPlan } from './screen.js';
import { asksAboutGuards, everyFileLines, showPlan } from './setup-plan.js';
import { showsTokens } from './setup-screens.js';
import { goOnWithCommands, type Halt, type Unasked } from './unasked-commands.js';

const SIZES: Readonly<Record<string, string>> = {
  small: 'the basics: notes, guards, memory',
  medium: 'the basics, decisions, a map, tidy code',
  full: 'all that, and test and double-code checks',
};
const SIZE_COLUMN = 8;

const STOP: Halt = [];
const STOP_HERE = 'No, stop here';

const UNCHECKED = "Git could not be checked, so we can't say whether it could undo the setup.";
const GIT_LINES: Readonly<Record<Exclude<GitState, 'clean'>, string>> = {
  dirty: 'You have changes that are not committed. Git could not tell them from ours.',
  'not-a-repo': 'This folder does not use git, so git could not undo the setup.',
  ignored: 'Git ignores this folder, so it could not undo the setup.',
  unknown: UNCHECKED,
  filters: UNCHECKED,
};

function sizeLabel(theme: Theme, { name, description }: Catalog['presets'][number]): string {
  const budget = (budgets.alwaysOnContext as Readonly<Record<string, unknown>>)[name];
  const about = `${name.padEnd(SIZE_COLUMN)}${SIZES[name] ?? description}`;
  if (!showsTokens(theme) || typeof budget !== 'number') return about;
  return `${about} ${theme.signs.note} up to ${budget.toLocaleString('en-US')} tokens`;
}

/** Asks how much to set up, each size with the tokens Claude then reads in every session. */
export async function askSize(
  { prompter, report }: Asking,
  { presets, defaultPreset }: Catalog,
): Promise<string | Cancelled> {
  const choices = presets.map((preset) => ({
    value: preset.name,
    label: sizeLabel(report.theme, preset),
  }));
  return (await prompter.select('How much would you like?', choices, defaultPreset)) ?? CANCELLED;
}

async function goOnLeavingOut(run: InitRun, planned: InitPlanned): Promise<Halt | undefined> {
  const { theme, show } = run.asking.report;
  if (!asksAboutGuards(run, planned)) {
    const leftOut = [...guardsLeftOut(planned.next.config), ...planned.optedOut];
    return (await goOnWithoutGuards(run.asking, leftOut)) ? undefined : STOP;
  }
  show(fold(theme, 'Your settings leave out the guards against dangerous commands.'));
  const words = { no: STOP_HERE, yes: 'Yes, without them' };
  return (await chosen(run.asking, 'Go on without the guards?', words)) === true ? undefined : STOP;
}

function onlyMakesNewFiles({ plan }: InitPlanned): boolean {
  return [...plan.writes.keys()].every((file) => plan.expected.get(file) === null);
}

// Nothing of the person's can be lost where setup only makes new files, so the plan says it in a row and no question
// comes. Without a clear answer from git the question stays.
function gitRow({ flags }: InitRun, planned: InitPlanned, git: GitState): string | undefined {
  if (!onlyMakesNewFiles(planned)) return undefined;
  if (git === 'ignored') return 'ignores this folder, so it keeps no record of it';
  if (git !== 'not-a-repo') return undefined;
  return flags.guided === true
    ? 'not used here yet; type git init to be able to undo later changes'
    : 'not used here yet; the first step afterwards shows how';
}

async function goOnWithGit(
  { asking, root, brand, flags }: InitRun,
  git: GitState,
): Promise<Halt | undefined> {
  if (git === 'clean') return undefined;
  if (!asking.interactive) {
    warnWithoutGit(asking, git, root);
    return undefined;
  }
  const { theme, show, warn } = asking.report;
  // The project's own git config is what stands in the way here, and only this sentence says so.
  if (git === 'filters') warn(`${root} ${gitProblem(git)}.`);
  show([
    ...fold(theme, GIT_LINES[git]),
    ...fold(theme, `${brand.displayName} keeps a backup of each file it changes.`),
    ...(flags.guided === true && git === 'not-a-repo' ? fold(theme, GIT_FOR_BEGINNERS) : []),
  ]);
  const words = { no: STOP_HERE, yes: 'Yes, go on' };
  return (await chosen(asking, 'Go on anyway?', words)) === true ? undefined : STOP;
}

async function agreesToWrite(run: InitRun, planned: InitPlanned, git?: string): Promise<Halt | undefined> {
  showPlan(run, planned, git);
  // The gate that comes next brings its own empty lines, which `agreesToPlan` would add to.
  if (!run.asking.interactive) return (await confirmApply(run.asking)) ? undefined : STOP;
  const show = (text: string): void => {
    run.session.context.output.stdout(text);
  };
  const yes = await agreesToPlan(run.asking, show, {
    command: WORDS.setup,
    question: 'Write these files?',
    everyFile: () => everyFileLines(run, planned),
  });
  return yes ? undefined : STOP;
}

/**
 * Asks a person what is open before the plan, shows the plan and asks for the yes to it; undefined means go on.
 * With `--yes` the same plan stands there and nothing is asked.
 */
export async function goAheadInPerson(
  run: InitRun,
  planned: InitPlanned,
  { unasked, git }: { readonly unasked: Unasked | undefined; readonly git: GitState },
): Promise<Halt | undefined> {
  const leavesOut = await goOnLeavingOut(run, planned);
  if (leavesOut !== undefined) return leavesOut;
  if (!(await goOnWithChecks(run, planned, run.flags.permissions === RELAXED))) return STOP;
  const row = gitRow(run, planned, git);
  return (
    (await goOnWithCommands(run, unasked)) ??
    (row === undefined ? await goOnWithGit(run, git) : undefined) ??
    (await agreesToWrite(run, planned, row))
  );
}

/** Says that setup stopped, what Spec Kit left behind before it did, and what to run instead. */
export function sayStopped(
  { asking, brand }: InitRun,
  specKit?: Planned['specKit'] | SpecKitCancelled,
  instead: Halt = STOP,
): void {
  const { theme, show } = asking.report;
  const left = leftBySpecKit(specKit);
  const wrote = left === undefined ? 'Nothing was written.' : `${brand.displayName} wrote nothing. ${left}`;
  const [said = '', command] = wrote.split(/(?<= run:) /);
  show(
    [
      ...fold(theme, badge(theme, 'note', `Stopped. ${said}`)),
      ...(command === undefined ? [] : fold(theme, toned('command', command))),
    ],
    instead,
  );
}
