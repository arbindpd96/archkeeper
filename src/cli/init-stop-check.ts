import type { Brand } from '../core/brand.js';
import { type LanguageTest, languageTest } from '../core/command-table.js';
import { npxLine } from '../core/command-words.js';
import { configPath } from '../core/config.js';
import { TASK_FILES } from '../core/doctor/audit/task-files.js';
import { UsageError } from '../core/errors.js';
import { detectedTools } from '../core/format-tools.js';
import { isRecord, parseJson } from '../core/json.js';
import { SETTINGS_FILE } from '../core/manifest-schema.js';
import { HELD_REASONS } from '../core/held-scripts.js';
import { LOCAL_SETTINGS_FILE } from '../core/targets.js';
import { type Stack, STACK_NAMES, STACKS } from '../core/schema-parts.js';
import { quotedCommand } from '../core/shown.js';
import type { StackProfile } from '../core/stack-profile.js';
import { quoted } from '../core/text.js';
import { programTool } from '../hooks/runtime/project-tools.js';
import { commandMeaning } from '../hooks/runtime/stop/agreement.js';
import { chosen } from './asking.js';
import { CANCELLED, type Cancelled } from './cancelled.js';
import { GIT_WORDS } from './git-words.js';
import type { ConfigAnswers, NextConfig } from './project-config.js';
import type { InitRun } from './init-run.js';
import type { Settled } from './init-tools.js';
import { type Content, fold, toned } from './look/lines.js';
import { npmRunsSaid, npmSettingsSaid } from './npm-settings.js';
import { projectView } from './project-view.js';
import { hookRuns, isSelected, type Planned } from './run.js';
import { commandLast, wholeCommands } from './screen.js';
import { stopExample } from './stop-example.js';
import { STOP_CHECK, STOP_OPTION, stopCommand } from './stop-option.js';
import { scriptLines, showBeforeAsking } from './unasked-commands.js';

const optionPlace = (brand: Brand): string =>
  `${STOP_OPTION} under options.${STOP_CHECK} in ${configPath(brand)}`;

// A test script that starts a watcher would hold every stop until the hook's timeout.
function exitingTestScript(profile: StackProfile): boolean {
  return profile.commands.some(
    (command) => command.stack === 'ts' && command.purpose === 'test' && command.watches !== true,
  );
}

/** The test command that the stop check can run for a stack, and whether a project has it. */
interface TestCommand {
  readonly words: readonly string[];
  readonly isIn: (profile: StackProfile, tools: readonly string[]) => boolean;
}

const TEST_COMMANDS: Readonly<Record<Stack, TestCommand>> = {
  ts: {
    words: ['npm', 'run', 'test'],
    // Under Yarn Plug'n'Play there is no node_modules/.bin, so npm finds none of the script's tools.
    isIn: (profile) => profile.pnp !== true && exitingTestScript(profile),
  },
  python: { words: ['pytest'], isIn: (_, tools) => tools.includes('pytest') },
};

/**
 * The test command setup proposes for the stop check: the npm test script, else pytest.
 * It is npm under every package manager, since npm ships with Node.js.
 */
export function proposedStopCommand(
  profile: StackProfile,
  { stack, tools }: Pick<Settled, 'stack' | 'tools'>,
): string[] | undefined {
  const owner = STACKS.find((name) => stack.includes(name) && TEST_COMMANDS[name].isIn(profile, tools));
  return owner && [...TEST_COMMANDS[owner].words];
}

function refuseFlag(problem: string, hint: string, ...run: readonly string[]): never {
  throw new UsageError({ file: '--stop-check', location: '', problem, hint, run });
}

function refuseWithoutCommand(profile: StackProfile, stack: readonly Stack[], where: string): never {
  // Detection found a test command for each of these, and --stack or the config's stack leaves them out.
  const owners = STACKS.filter(
    (name) => !stack.includes(name) && TEST_COMMANDS[name].isIn(profile, detectedTools(profile, [name])),
  );
  if (owners.length > 0) {
    const commands = owners.map((owner) => quoted(TEST_COMMANDS[owner].words.join(' '))).join(' and ');
    const is = owners.length === 1 ? 'is' : 'are';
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
      `set nodeLinker: node-modules in .yarnrc.yml and run yarn install, then run ${npxLine('setup', '--stop-check')} again`,
      npxLine('setup', '--stop-check'),
    );
  }
  refuseFlag(
    'found no test command: no package.json test script that exits on its own, and no pytest',
    `set ${where} to yours, such as ["vitest", "run"]`,
  );
}

function warnKept(run: InitRun, kept: readonly string[], detected: readonly string[] | undefined): void {
  if (detected === undefined || JSON.stringify(kept) === JSON.stringify(detected)) return;
  const [keptText, detectedText] = [quotedCommand(kept), quotedCommand(detected)];
  run.asking.report.warn(
    `--stop-check keeps ${keptText} from ${STOP_OPTION} in ${configPath(run.brand)}, not the detected ${detectedText}`,
  );
}

// The flag overrides an earlier no, but never a command that the config already runs.
function flagged(run: InitRun, settled: Settled, profile: StackProfile): ConfigAnswers['options'] {
  const where = optionPlace(run.brand);
  if (!isSelected(settled, STOP_CHECK)) {
    refuseFlag(
      'needs the stop-check module, which only the full preset has',
      `pass --preset full or --parts +stop-check; ${where} holds its command`,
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

// A warning and no refusal, since the folder may become a repository later.
function warnOfUnlisted(run: InitRun): void {
  const state = run.session.context.gitState(run.rootReal);
  if (state === 'clean' || state === 'dirty') return;
  run.asking.report.warn(
    `the stop check runs only on changes git lists, and git cannot list them in ${run.root}, so it runs nothing ` +
      `there; ${GIT_WORDS[state].fix}.`,
  );
}

/** What the stop check's question, or its flag, leaves: the options to record, and what a yes has seen. */
export interface StopChoice {
  readonly options?: ConfigAnswers['options'];
  /** The id of the command as it stood when its question was asked, for `agrees` to compare. */
  readonly seen?: string;
}

// Only what the hook itself finds on this computer. On Windows it takes an .exe alone, which Maven and Gradle lack.
function runnableTest(
  rootReal: string,
  profile: StackProfile,
  stack: readonly Stack[],
): LanguageTest | undefined {
  const test = languageTest(profile, stack, projectView(rootReal));
  const [program = ''] = test?.command.split(' ') ?? [];
  return 'tool' in programTool(rootReal, program) ? test : undefined;
}

// Shows what the command stands for, then asks. What is shown and what a yes covers come from one reading.
async function askStopCheck(
  run: InitRun,
  command: string[],
  own?: LanguageTest,
): Promise<StopChoice | Cancelled> {
  const meaning = commandMeaning(run.rootReal, command);
  const { theme } = run.asking.report;
  const { script, settings } = 'id' in meaning ? meaning : {};
  const text = command.join(' ');
  showBeforeAsking(run.asking.report, 1, [
    [
      ...fold(theme, toned('look', text)),
      ...scriptLines(theme, npmRunsSaid(run.rootReal, command, script), npmSettingsSaid(settings)),
      ...(own?.refused === undefined
        ? []
        : fold(theme, `This project also has ${own.refused}, which the check cannot run.`)),
      ...fold(
        theme,
        `It runs without asking, with any code in this project. Say yes only if you trust it${own === undefined ? '' : ' and it ends by itself'}.`,
      ),
    ],
  ]);
  const question = `Run ${text} each time Claude wants to stop?`;
  const yes = await chosen(run.asking, question, { no: 'No', yes: 'Yes' });
  if (yes === undefined) return CANCELLED;
  if (!yes) return { options: { [STOP_CHECK]: { [STOP_OPTION]: [] } } };
  warnOfUnlisted(run);
  const options = { [STOP_CHECK]: { [STOP_OPTION]: command } };
  return 'id' in meaning ? { options, seen: meaning.id } : { options };
}

// A guided answer only turns the check on: whoever gave it has not seen yet what the command runs, so the question comes.
async function turnedOn(
  run: InitRun,
  options: ConfigAnswers['options'],
  proposed: string[] | undefined,
): Promise<StopChoice | Cancelled> {
  const isAnswer = run.asking.interactive && !run.agreesByFlag;
  if (isAnswer && options !== undefined && proposed !== undefined) return askStopCheck(run, proposed);
  warnOfUnlisted(run);
  return options === undefined ? {} : { options };
}

function isOpen(settled: Settled, isNamed: boolean): boolean {
  const command = stopCommand(settled.next.config);
  return isSelected(settled, STOP_CHECK) && (command === undefined || (isNamed && command.length === 0));
}

/**
 * The stop check's command that init records, from `--stop-check` or a question; without options it records nothing.
 * A no is recorded as `[]`, so nobody is asked twice (ADR-0015), unless `isNamed`: they turn on this very part.
 */
export async function chooseStopCheck(
  run: InitRun,
  settled: Settled,
  profile: StackProfile,
  isNamed = false,
): Promise<StopChoice | Cancelled> {
  const proposed = proposedStopCommand(profile, settled);
  if (run.flags.stopCheck === true) return turnedOn(run, flagged(run, settled, profile), proposed);
  if (!run.asking.interactive || run.flags.guided === true || !isOpen(settled, isNamed)) return {};
  if (proposed !== undefined) return askStopCheck(run, proposed);
  const test = runnableTest(run.rootReal, profile, settled.stack);
  return test === undefined ? {} : askStopCheck(run, test.command.split(' '), test);
}

/**
 * A stop check that is on without a command, and whether naming it gets further: to a question, or to a line to paste.
 * After an earlier no in a project without a command to ask about, it does not.
 */
export function waitingStopCheck(
  rootReal: string,
  settled: Settled,
  profile: StackProfile,
): { readonly helps: boolean } | undefined {
  if (!isOpen(settled, true)) return undefined;
  const isUnasked = stopCommand(settled.next.config) === undefined;
  const known = proposedStopCommand(profile, settled) ?? runnableTest(rootReal, profile, settled.stack);
  return { helps: isUnasked || known !== undefined };
}

/** The test command detection finds for a plan's stack, which is the one `--stop-check` stands for. */
export function detectedStopCommand({ profile, stack }: Planned): string[] | undefined {
  return proposedStopCommand(profile, { stack, tools: detectedTools(profile, stack) });
}

// What to paste, and where. A key the config has already is not named again, since of two the same the last one counts.
function lineToPaste(
  { text }: NextConfig,
  example: readonly string[],
): readonly [place: string, line: string] {
  const read = parseJson(text);
  const options = read.ok && isRecord(read.value) ? read.value.options : undefined;
  const command = `"${STOP_OPTION}": [${example.map((word) => `"${word}"`).join(', ')}]`;
  const whole = `"${STOP_CHECK}": { ${command} }`;
  if (!isRecord(options)) return ['', `"options": { ${whole} }`];
  return isRecord(options[STOP_CHECK]) ? [` under "${STOP_CHECK}"`, command] : [' under "options"', whole];
}

const TO_PASTE = /(?<=with your command:) (".+[\]}]) (?=Then run )/;

/** A Next step as a screen shows it: what to paste or to run last stands alone and whole, so that it can be copied. */
export function stepTexts(step: string): Content[] {
  const [before = '', line, after = ''] = step.split(TO_PASTE);
  if (line === undefined) return commandLast(step);
  return [wholeCommands(before), toned('command', line), wholeCommands(after)];
}

/** What the Next step about the stop check needs of a run. */
type StepsRun = Pick<InitRun, 'rootReal' | 'brand'>;

// The flag sets only a script of package.json or pytest (ADR-0023). Another language's command needs its question, and
// where there is none the step shows what to paste.
function offStep({ rootReal, brand }: StepsRun, planned: Planned): string {
  const turnOn = (command: string): string => `The stop check is off. Turn it on with ${command}.`;
  if (detectedStopCommand(planned) !== undefined) return turnOn(npxLine('setup', '--stop-check'));
  if (runnableTest(rootReal, planned.profile, planned.stack) !== undefined) {
    return turnOn(npxLine('parts', 'on', STOP_CHECK));
  }
  const view = projectView(rootReal);
  const [place, line] = lineToPaste(planned.next, stopExample(planned.profile, view));
  const names = view.list('');
  const runners = Object.entries(TASK_FILES).filter(([, files]) =>
    files.some((file) => names.includes(file)),
  );
  const never = runners.map(([program]) => program).join(' or ');
  return (
    `The stop check is off: it found no test command that it can run${never && `, and it never runs ${never}`}. ` +
    `Add this${place} in ${configPath(brand)}, with your command: ${line} ` +
    `Then run ${npxLine('update')}, which asks for your yes.`
  );
}

// Why the hook of a left-out stop check stays: init removes nothing, and update has a reason to keep it.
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

/** The Next step about the stop check: what it runs, that it is off, or why it still runs; none after a recorded no. */
export function stopCheckSteps(run: StepsRun, planned: Planned, updating = false): string[] {
  const { brand } = run;
  const selected = planned.modules.includes(STOP_CHECK);
  const command = stopCommand(planned.next.config);
  const where = optionPlace(brand);
  if (!hookRuns(planned, STOP_CHECK, brand)) return [];
  if (selected && command === undefined) return [offStep(run, planned)];
  if (command === undefined || command.length === 0) return [];
  if (planned.stopCheckOff !== undefined) return [planned.stopCheckOff];
  const runs = quotedCommand(command);
  // The short name of the option keeps this line within the 100 columns of the recorded demo.
  return selected
    ? [`The stop check runs ${runs} before Claude stops (${STOP_OPTION} in ${configPath(brand)}).`]
    : [stillRunsStep(runs, where, stillRunsWhy(planned, brand, updating))];
}
