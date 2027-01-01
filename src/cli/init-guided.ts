import path from 'node:path';
import { detectedTools } from '../core/format-tools.js';
import { secretKinds } from '../core/secrets.js';
import type { StackProfile } from '../core/stack-profile.js';
import { quoted } from '../core/text.js';
import { CANCELLED, type Cancelled } from './cancelled.js';
import { stackFlag } from './init-answers.js';
import { type ExistingConfig, moduleChanges } from './project-config.js';
import type { InitFlags, InitRun } from './init-run.js';
import { proposedStopCommand } from './init-stop-check.js';
import { lstatOrUndefined, regularFiles } from './project-files.js';
import type { Choice } from './prompts.js';
import type { Planned } from './run.js';
import { STOP_CHECK } from './stop-option.js';

const FIRST_TASK = 'first-task';
/** The memory the first-task module writes, which the session-start hook finds as the feature in progress. */
export const FIRST_TASK_FILE = 'docs/features/first-task/MEMORY.md';
const FEATURE_MEMORY = /^docs\/features\/[^_/][^/]*\/MEMORY\.md$/i;
const FEATURES = 'docs/features';
const MAX_BUILDING = 120;
// The module's own default, recorded when a skipped question must not leave a line someone else committed.
const NOT_SAID = 'not said yet';
const INVISIBLE = /[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu;
// Letters of any script, digits and everyday punctuation. Without `:`, `<`, `{`, `@`, a backtick or a line break,
// no typed text can form a kit marker, a comment, a template variable, an import, a code span or frontmatter.
const NOT_PLAIN = /[^\p{L}\p{M}\p{N} .,;'’!?()&+/#%-]+/gu;

/** How much the agent keeps track of, as `init --guided` asks it: each answer stands for one preset. */
export type Tracking = 'basics' | 'reasons' | 'tests';

/** What `init --guided` settled: the typed line made safe, the tracking when asked, and whether to add the first task. */
export interface GuidedAnswers {
  readonly building: string;
  /** Undefined when a flag or the config already names the preset, or nothing could be asked. */
  readonly tracking: Tracking | undefined;
  readonly firstTask: boolean;
}

const TRACKING_FLAGS: Readonly<Record<Tracking, Pick<InitFlags, 'preset' | 'stopCheck'>>> = {
  basics: { preset: 'small' },
  reasons: { preset: 'medium' },
  tests: { preset: 'full', stopCheck: true },
};

/** Makes a typed line safe to write into a memory file: one line of plain words, at most 120 characters. */
export function plainLine(typed: string): string {
  const words = typed.replace(INVISIBLE, '').normalize('NFC').replace(NOT_PLAIN, ' ').replace(/ +/g, ' ');
  return Array.from(words.trim()).slice(0, MAX_BUILDING).join('').trim();
}

/** Maps the guided answers to the flags and options a plain init run plans from; every other flag stays as given. */
export function guidedChoices(
  flags: InitFlags,
  { building, tracking, firstTask }: GuidedAnswers,
): Pick<InitRun, 'flags' | 'options'> {
  const chosen = tracking === undefined ? {} : TRACKING_FLAGS[tracking];
  if (!firstTask) return { flags: { ...flags, ...chosen } };
  const modules = [...(flags.modules === undefined ? [] : [flags.modules]), `+${FIRST_TASK}`].join(',');
  const options = building === '' ? {} : { options: { [FIRST_TASK]: { building } } };
  return { flags: { ...flags, ...chosen, modules }, ...options };
}

const isSymlink = (absolute: string): boolean => lstatOrUndefined(absolute)?.isSymbolicLink() === true;

// Only a project with no feature memory yet gets one: a second in progress would leave the session-start hook with no
// single feature to show. The hook follows no symlink, so it would never find one in a linked folder.
function needsFirstTask(run: InitRun, { add, remove }: ReturnType<typeof moduleChanges>): boolean {
  const settled = add.includes(FIRST_TASK) || remove.includes(FIRST_TASK);
  if (settled || remove.includes('feature-memory')) return false;
  if (['docs', FEATURES].some((folder) => isSymlink(path.join(run.rootReal, folder)))) return false;
  const nested = (folder: string): boolean => folder.split('/').length > 3;
  const files = regularFiles(run.rootReal, FEATURES, 'the look for feature memories', nested);
  return !files.some((file) => FEATURE_MEMORY.test(file));
}

// The third choice names its command, as the stop check's own question does, since picking it is the yes to running
// it (ADR-0015).
function trackingChoices(testCommand: readonly string[] | undefined): Choice<Tracking>[] {
  const choices: Choice<Tracking>[] = [
    { value: 'basics', label: 'The basics: safety checks, and notes on what you are working on' },
    {
      value: 'reasons',
      label: 'Also why things were decided, and a map of the project',
      hint: 'recommended',
    },
  ];
  if (testCommand === undefined) return choices;
  const label = `Also run your tests, ${quoted(testCommand.join(' '))}, without asking, before the agent says it is done`;
  const hint =
    'so any code they use runs too, even code the agent writes or downloads; they must end on their own, not keep watching';
  return [...choices, { value: 'tests', label, hint }];
}

/** Whether a typed line looks like a password or key, even one that hidden characters or accents split. */
export function looksSecret(typed: string, plain: string): boolean {
  const joined = typed
    .normalize('NFD')
    .replace(INVISIBLE, '')
    .replace(/[\p{C}\p{M}]/gu, '');
  return [typed, joined, plain].some((line) => secretKinds(line).length > 0);
}

async function askBuilding(run: InitRun, skipped: string): Promise<string | Cancelled> {
  const { prompter, report } = run.asking;
  const typed = await prompter.text('What are you building? (one line, or Enter to skip)');
  if (typed === undefined) return CANCELLED;
  const plain = plainLine(typed);
  if (!looksSecret(typed, plain)) return plain === '' ? skipped : plain;
  report.warn('that line looks like it holds a password or key, so it is left out');
  return skipped;
}

// `--stop-check` is the third choice already, and the other two would only refuse it.
async function askTracking(
  run: InitRun,
  profile: StackProfile,
  removed: readonly string[],
): Promise<Tracking | Cancelled> {
  if (run.flags.stopCheck === true) return 'tests';
  const stack = stackFlag(run.flags.stack) ?? profile.stack;
  const command = removed.includes(STOP_CHECK)
    ? undefined
    : proposedStopCommand(profile, { stack, tools: detectedTools(profile, stack) });
  const question = 'How much should the agent keep track of?';
  return (await run.asking.prompter.select(question, trackingChoices(command), 'reasons')) ?? CANCELLED;
}

/**
 * The run `init --guided` goes on with: at most two plain questions on a terminal, none otherwise, turned into the
 * flags and options of a plain run; `chooseAgents` asks the third. The second is skipped when a flag or the config
 * settles the preset, and the first when no first task is added. CANCELLED when the person cancels.
 */
export async function guidedRun(
  run: InitRun,
  profile: StackProfile,
  existing: ExistingConfig | undefined,
): Promise<InitRun | Cancelled> {
  const { flags, asking } = run;
  const changes = moduleChanges(flags.modules, existing?.config, run.session.catalog);
  const firstTask = needsFirstTask(run, changes);
  const skipped = existing === undefined ? '' : NOT_SAID;
  const building = firstTask && asking.interactive ? await askBuilding(run, skipped) : '';
  if (building === CANCELLED) return CANCELLED;
  const asksTracking = asking.interactive && flags.preset === undefined && existing === undefined;
  const tracking = asksTracking ? await askTracking(run, profile, changes.remove) : undefined;
  if (tracking === CANCELLED) return CANCELLED;
  return { ...run, ...guidedChoices(flags, { building, tracking, firstTask }) };
}

/** The three plain lines a guided init ends with once it wrote the first task; undefined for any other run. */
export function guidedSteps(run: InitRun, planned: Planned): string[] | undefined {
  if (run.flags.guided !== true || !planned.plan.writes.has(FIRST_TASK_FILE)) return undefined;
  return [
    'Open Claude Code in this folder: claude (close it first if it is already open)',
    'Say: start',
    `Your notes are in ${FIRST_TASK_FILE}`,
  ];
}
