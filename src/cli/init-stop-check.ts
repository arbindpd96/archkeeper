import type { Brand } from '../core/brand.js';
import { configPath } from '../core/config.js';
import { UsageError } from '../core/errors.js';
import { detectedTools } from '../core/format-tools.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { HELD_REASONS } from '../core/held-scripts.js';
import { LOCAL_SETTINGS_FILE } from '../core/targets.js';
import { type Stack, STACK_NAMES, STACKS } from '../core/schema-parts.js';
import type { StackProfile } from '../core/stack-profile.js';
import { quoted } from '../core/text.js';
import { gitFix } from './asking.js';
import { CANCELLED, type Cancelled } from './cancelled.js';
import type { ConfigAnswers } from './project-config.js';
import type { InitRun } from './init-run.js';
import type { Settled } from './init-tools.js';
import { hookRuns, isSelected, type Planned } from './run.js';
import { STOP_CHECK, STOP_OPTION, stopCommand } from './stop-option.js';

const optionPlace = (brand: Brand): string =>
  `${STOP_OPTION} under options.${STOP_CHECK} in ${configPath(brand)}`;

function exitingTestScript(profile: StackProfile): boolean {
  return profile.commands.some(
    (command) => command.stack === 'ts' && command.purpose === 'test' && command.watches !== true,
  );
}

/**
 * The test command init proposes for the stop check (#38): the package.json `test` script through npm, whatever the
 * package manager, since npm ships with Node.js, unless the script starts a watcher, which would hold every stop
 * until its timeout, or Yarn Plug'n'Play installs the packages, which leaves no `node_modules/.bin` for npm to run the
 * script's tools from; else `pytest` where detection found it. TS/JS comes first in a mixed project, and only a stack
 * in effect counts.
 */
export function proposedStopCommand(
  profile: StackProfile,
  settled: Pick<Settled, 'stack' | 'tools'>,
): string[] | undefined {
  const npmRuns = profile.pnp !== true && exitingTestScript(profile);
  if (npmRuns && settled.stack.includes('ts')) return ['npm', 'run', 'test'];
  return settled.tools.includes('pytest') ? ['pytest'] : undefined;
}

function refuseFlag(problem: string, hint: string): never {
  throw new UsageError({ file: '--stop-check', location: '', problem, hint });
}

// The test commands detection found for a stack that --stack or the config's stack leaves out, each with its stack.
function leftOutCommands(profile: StackProfile, stack: readonly Stack[]): [command: string, owner: Stack][] {
  const found: [string, Stack][] = [];
  if (profile.pnp !== true && exitingTestScript(profile)) found.push(['npm run test', 'ts']);
  if (detectedTools(profile, ['python']).includes('pytest')) found.push(['pytest', 'python']);
  return found.filter(([, owner]) => !stack.includes(owner));
}

// A test command of a stack the run leaves out is there, but only a stack in effect counts; under Yarn Plug'n'Play,
// the test script is there but npm finds none of the tools it runs.
function refuseWithoutCommand(profile: StackProfile, stack: readonly Stack[], where: string): never {
  const leftOut = leftOutCommands(profile, stack);
  if (leftOut.length > 0) {
    const commands = leftOut.map(([command]) => quoted(command)).join(' and ');
    const owners = leftOut.map(([, owner]) => owner);
    const is = leftOut.length === 1 ? 'is' : 'are';
    const languages = owners.map((owner) => STACK_NAMES[owner]).join(' and ');
    const flag = STACKS.filter((name) => stack.includes(name) || owners.includes(name)).join(',');
    refuseFlag(
      `found no test command: the detected ${commands} ${is} for ${languages}, which --stack or the config's stack leaves out`,
      `pass --stack ${flag}, or set ${where}`,
    );
  }
  if (profile.pnp === true && exitingTestScript(profile)) {
    refuseFlag(
      "found no test command: Yarn Plug'n'Play installs no node_modules for npm to run the test script from, and no pytest",
      'set nodeLinker: node-modules in .yarnrc.yml and run yarn install, then run init with --stop-check again',
    );
  }
  refuseFlag(
    'found no test command: no package.json test script that exits on its own, and no pytest',
    `set ${where} to yours, such as ["vitest", "run"]`,
  );
}

// A command the config already runs is the config's, so --stop-check keeps it, and says so where it is not the one
// init detected.
function warnKept(run: InitRun, kept: readonly string[], detected: readonly string[] | undefined): void {
  if (detected === undefined || JSON.stringify(kept) === JSON.stringify(detected)) return;
  const [keptText, detectedText] = [quoted(kept.join(' ')), quoted(detected.join(' '))];
  run.asking.report.warn(
    `--stop-check keeps ${keptText} from ${STOP_OPTION} in ${configPath(run.brand)}, not the detected ${detectedText}`,
  );
}

// --stop-check turns the check on with the detected command, an earlier no included, and keeps a command the config
// already runs.
function flagged(run: InitRun, settled: Settled, profile: StackProfile): ConfigAnswers['options'] {
  const where = optionPlace(run.brand);
  if (!isSelected(settled, STOP_CHECK)) {
    refuseFlag(
      'needs the stop-check module, which only the full preset has',
      `pass --preset full or --modules +stop-check; ${where} holds its command`,
    );
  }
  const current = stopCommand(settled.next.config) ?? [];
  const proposed = proposedStopCommand(profile, settled);
  if (current.length > 0) {
    warnKept(run, current, proposed);
    return undefined;
  }
  if (proposed === undefined) refuseWithoutCommand(profile, settled.stack, where);
  return { [STOP_CHECK]: { [STOP_OPTION]: proposed } };
}

// The hook checks only the changes git lists, so init says where git lists none, and records the command all the
// same: the folder may become a repository later.
function warnWithoutGit(run: InitRun): void {
  const state = run.session.context.gitState(run.rootReal);
  if (state === 'clean' || state === 'dirty') return;
  run.asking.report.warn(
    `the stop check runs only on changes git lists, and git cannot list them in ${run.root}, so it runs nothing ` +
      `there; ${gitFix(state)}.`,
  );
}

/**
 * The stop check's command init records in the config (#38, ADR-0015), while the stop-check module is selected:
 * `--stop-check` sets the detected one; else, while the config has no `checks.stop`, an interactive run asks with the
 * exact command, defaulting to no, and records a no as `[]`, so it never asks again, and a scripted run, or a guided
 * one, whose own question sets the flag, records nothing. Turning it on where git cannot list the folder's changes
 * warns. CANCELLED when the user cancels the question.
 */
export async function stopCheckOptions(
  run: InitRun,
  settled: Settled,
  profile: StackProfile,
): Promise<ConfigAnswers['options'] | Cancelled> {
  if (run.flags.stopCheck === true) {
    const options = flagged(run, settled, profile);
    warnWithoutGit(run);
    return options;
  }
  const proposed = proposedStopCommand(profile, settled);
  if (
    !run.asking.interactive ||
    run.flags.guided === true ||
    !isSelected(settled, STOP_CHECK) ||
    stopCommand(settled.next.config) !== undefined ||
    proposed === undefined
  ) {
    return undefined;
  }
  const question = `Turn on the stop check? Before Claude stops, it runs ${quoted(proposed.join(' '))} without asking, and so whatever it collects in this folder, code Claude writes, clones or downloads included. The command must exit on its own, with no watch mode.`;
  const yes = await run.asking.prompter.confirm(question, false);
  if (yes === undefined) return CANCELLED;
  if (!yes) return { [STOP_CHECK]: { [STOP_OPTION]: [] } };
  warnWithoutGit(run);
  return { [STOP_CHECK]: { [STOP_OPTION]: proposed } };
}

/** The test command detection finds for a plan's stack, which is the one `--stop-check` stands for. */
export function detectedStopCommand({ profile, stack }: Planned): string[] | undefined {
  return proposedStopCommand(profile, { stack, tools: detectedTools(profile, stack) });
}

// The step for a check with no command offers --stop-check only where init finds one for the flag to set.
function offStep(planned: Planned, where: string): string {
  const flag = detectedStopCommand(planned) === undefined ? '' : ', or run init with --stop-check';
  return `The stop check is off: set ${where}${flag}.`;
}

// Why the hook of a left-out stop check stays: init keeps what it installed, which update removes; update keeps it
// while the user changed it, or while a registration in either settings file, or one it cannot read, may still run it.
type StillRuns = 'init' | 'changed' | keyof typeof HELD_REASONS;

const HELD_KEYS = Object.keys(HELD_REASONS) as (keyof typeof HELD_REASONS)[];

function stillRunsWhy(planned: Planned, brand: Brand, updating: boolean): StillRuns {
  if (!updating) return 'init';
  const held = planned.plan.held?.get(`${brand.hookDir}/${STOP_CHECK}.mjs`);
  return HELD_KEYS.find((key) => HELD_REASONS[key] === held) ?? 'changed';
}

function stillRunsStep(runs: string, where: string, why: StillRuns): string {
  const head = `The stop check still runs ${runs} before Claude stops`;
  const off = `to turn it off now, set ${where} to []`;
  const keeps = (since: string, deleting = ''): string =>
    `${head}: update keeps its hook while ${since}; ${off}${deleting}.`;
  const unread = (file: string): string =>
    keeps(`${file} is not a file the kit reads, since a registration there may still run it`);
  const registered = (file: string): string =>
    keeps(`a registration in ${file} still runs it`, ', or delete that registration');
  const steps: Record<StillRuns, string> = {
    init: `${head}, until update removes its hook; ${off}.`,
    changed: keeps('you have changed it'),
    registered: registered(SETTINGS_FILE),
    registeredLocally: registered(LOCAL_SETTINGS_FILE),
    unread: unread(SETTINGS_FILE),
    unreadLocally: unread(LOCAL_SETTINGS_FILE),
  };
  return steps[why];
}

/**
 * The Next steps line while the stop-check module is in: the command it runs and where the config sets it, or, while
 * the config sets no `checks.stop`, that it runs nothing until one is set; none after a no, recorded as `[]`. While
 * the module is left out but the hook stays, the line says the command still runs: after init, until update removes
 * the hook; after update, while the user has changed it, or while a registration in `.claude/settings.json` or
 * `.claude/settings.local.json` runs it or that file is not one the kit reads, as the plan's held reason says. A
 * line that asks for an edit names the option's place in full, `checks.stop under options.stop-check`, while the
 * runs line keeps to one row of the stop-check tape's 100 columns.
 */
export function stopCheckSteps(planned: Planned, brand: Brand, updating = false): string[] {
  const selected = planned.modules.includes(STOP_CHECK);
  const command = stopCommand(planned.next.config);
  const where = optionPlace(brand);
  if (!hookRuns(planned, STOP_CHECK, brand)) return [];
  if (selected && command === undefined) return [offStep(planned, where)];
  if (command === undefined || command.length === 0) return [];
  if (planned.stopCheckOff !== undefined) return [planned.stopCheckOff];
  const runs = quoted(command.join(' '));
  return selected
    ? [`The stop check runs ${runs} before Claude stops (${STOP_OPTION} in ${configPath(brand)}).`]
    : [stillRunsStep(runs, where, stillRunsWhy(planned, brand, updating))];
}
