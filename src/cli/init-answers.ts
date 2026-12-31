import budgets from '../../budgets.json' with { type: 'json' };
import type { Brand } from '../core/brand.js';
import { configPath } from '../core/config.js';
import type { ProjectConfig } from '../core/config-schema.js';
import { UsageError } from '../core/errors.js';
import type { Catalog } from '../core/loader.js';
import type { Lock } from '../core/lock.js';
import { type Stack, STACKS } from '../core/schema-parts.js';
import { quoted } from '../core/text.js';
import type { GitState } from './git-state.js';
import type { Choice, Prompter } from './prompts.js';
import { composeFlag } from './init-compose.js';
import { checkPermissionsFlag } from './init-permissions.js';
import type { Reporter } from './init-report.js';
import type { InitFlags } from './init-run.js';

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

const STACK_HINT = 'pass --stack ts, python, ts,python or none';

/** Reads `--stack ts|python|ts,python|none` (#27), or undefined when the flag is absent. */
export function stackFlag(value: string | undefined): Stack[] | undefined {
  if (value === undefined) return undefined;
  const names = value.split(',').map((name) => name.trim());
  if (names.length === 1 && names[0] === 'none') return [];
  const unknown = names.find((name) => !(STACKS as readonly string[]).includes(name));
  if (unknown !== undefined) {
    throw new UsageError({
      file: '--stack',
      location: '',
      problem: unknown === 'none' ? '"none" cannot go with a stack' : `${quoted(unknown)} is not a stack`,
      hint: STACK_HINT,
    });
  }
  return STACKS.filter((stack) => names.includes(stack));
}

/**
 * Applies `--modules +id,-id` (#27) to the config's own `add` and `remove` lists: `+id` or a bare `id` adds a
 * module, `-id` leaves one out, and an id moves out of the other list. An unknown id names the flag and the ids.
 */
export function moduleChanges(
  value: string | undefined,
  config: ProjectConfig | undefined,
  catalog: Catalog,
): { add: string[]; remove: string[] } {
  let add = [...(config?.modules.add ?? [])];
  let remove = [...(config?.modules.remove ?? [])];
  for (const item of (value ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '')) {
    const id = item.replace(/^[+-]/, '');
    if (!catalog.modules.has(id)) {
      const known = [...catalog.modules.keys()].join(', ');
      throw new UsageError({
        file: '--modules',
        location: '',
        problem: `${quoted(id)} is not a module`,
        hint: `use +id or -id with one of ${known}`,
      });
    }
    const removing = item.startsWith('-');
    add = removing ? add.filter((name) => name !== id) : [...new Set([...add, id])];
    remove = removing ? [...new Set([...remove, id])] : remove.filter((name) => name !== id);
  }
  return { add, remove };
}

/** Checks init's own flags before anything is read or asked, so a typo fails at once with the flag to fix (#27). */
export function checkInitFlags(
  flags: Pick<InitFlags, 'preset' | 'modules' | 'stack' | 'with' | 'permissions'>,
  catalog: Catalog,
): void {
  const names = catalog.presets.map((preset) => preset.name);
  if (flags.preset !== undefined && !names.includes(flags.preset)) {
    const problem = `${quoted(flags.preset)} is not a preset`;
    throw new UsageError({
      file: '--preset',
      location: '',
      problem,
      hint: `pass one of ${names.join(', ')}`,
    });
  }
  stackFlag(flags.stack);
  moduleChanges(flags.modules, undefined, catalog);
  composeFlag(flags.with);
  checkPermissionsFlag(flags.permissions, catalog);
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
 * The files the lock owns in the kit's hook folder, such as its stop-check bundle, which init keeps, and which go on
 * running, while their module is left out (M7 removes them).
 */
export function ownedHooks(lock: Lock | undefined, brand: Brand): string[] {
  return [...(lock?.files.keys() ?? [])].filter((file) => file.startsWith(`${brand.hookDir}/`));
}

/** The warning for guard modules the config leaves out, saying that what init installed earlier stays in place. */
export function guardsOffWarning(guards: readonly string[], installed: boolean, brand: Brand): string {
  const leaves = `modules.remove in ${configPath(brand)} leaves out ${guards.join(', ')}`;
  if (!installed) {
    return `${leaves}, so the guards against dangerous commands and leaked secrets are off for everyone who runs init with this config`;
  }
  return (
    `${leaves}, but init removes nothing it installed earlier: the guards and deny rules already here stay on ` +
    'until you remove them, and are off wherever init sets up this config fresh'
  );
}

/**
 * Asks whether to go on without the guard modules the config or --modules leaves out (#27), defaulting to no; the
 * plan has warned already, and only a terminal asks, since a scripted run needs --yes to write anyway.
 */
export async function goOnWithoutGuards(asking: Asking, guards: readonly string[]): Promise<boolean> {
  if (guards.length === 0 || !asking.interactive) return true;
  return (await asking.prompter.confirm(`Continue without ${guards.join(', ')}?`, false)) === true;
}

function tokens(preset: string): string {
  const budget = (budgets.alwaysOnContext as Readonly<Record<string, unknown>>)[preset];
  return typeof budget === 'number'
    ? `up to ${String(budget / 1000)}k tokens always loaded`
    : 'no context budget';
}

/**
 * The preset to install (#27): `--preset`, else the config's, as `update` would, else the user's pick from a list
 * that shows each preset's always-on token budget from budgets.json, else the catalog's default. Undefined when the
 * user cancels.
 */
export async function choosePreset(
  asking: Asking,
  catalog: Catalog,
  given: { readonly flag?: string | undefined; readonly configured?: string | undefined },
): Promise<string | undefined> {
  const known = given.flag ?? given.configured;
  if (known !== undefined || !asking.interactive) return known ?? catalog.defaultPreset;
  const choices: Choice<string>[] = catalog.presets.map((preset) => ({
    value: preset.name,
    label: preset.name,
    hint: `${preset.description.replace(/\.$/, '')} (${tokens(preset.name)})`,
  }));
  return asking.prompter.select('Choose a preset', choices, catalog.defaultPreset);
}

/** The line init prints for the chosen preset, with its always-on token budget. */
export function presetLine(preset: string): string {
  return `Preset: ${preset} (${tokens(preset)})`;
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
