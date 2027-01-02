import type { Brand } from '../core/brand.js';
import { npxLine, WORDS } from '../core/command-words.js';
import { configPath } from '../core/config.js';
import { quotedCommand } from '../core/shown.js';
import { isCommandList } from '../core/text.js';
import { chosen } from './asking.js';
import { CANCELLED, type Cancelled } from './cancelled.js';
import { isInstalled, onDisk, toolHooks } from './init-config-commands.js';
import { rows } from './look/blocks.js';
import { fold, indented, page, toned } from './look/lines.js';
import { type Theme, within } from './look/theme.js';
import type { Reporter } from './reporter.js';
import type { Planned, Run } from './run.js';
import type { StopAgreement } from './stop-agreement.js';
import { STOP_CHECK, stopCommand } from './stop-option.js';

const FORMAT_ON_EDIT = 'format-on-edit';
const WHEN_EDITED = 'each time Claude edits a file';
const WHEN_STOPPING = 'each time Claude wants to stop';
const TRUST = 'Say yes only if you trust whoever put it there.';
const INDENT = 2;
const WRAPPED = 4;
/** What a question itself takes of the window: its words, two answers, the keys and the blanks around them. */
const QUESTION_LINES = 6;

/** One thing that hooks would run without asking, with all that a person must see before they say yes to it. */
interface UnaskedCommand {
  readonly command: string;
  readonly when: string;
  readonly from: string;
  /** What npm runs for it, in words. */
  readonly runs?: string | undefined;
  /** What each `.npmrc` sets for it. */
  readonly settings?: readonly string[] | undefined;
  /** The parts whose hooks run it. */
  readonly parts: readonly string[];
}

/** What hooks would run here without asking and nobody has agreed to for good. */
export interface Unasked {
  readonly commands: readonly UnaskedCommand[];
  /** The settings file that turns on Claude Code's sandbox, which hooks run outside of. */
  readonly sandboxOnIn: string | undefined;
  /** Whether somebody else may have put one of the commands there. */
  readonly needsTrust: boolean;
  /** The parts that bring the hooks and that this run can leave out. */
  readonly parts: readonly string[];
  /** What a yes agrees to for the stop check, when its command is among these. */
  readonly stopId: string | undefined;
}

type UnaskedRun = Pick<Run, 'rootReal' | 'brand' | 'asking'>;

function firstLine(commands: number): string {
  if (commands === 1) return 'This would run here without asking you:';
  return `These ${String(commands)} would run here without asking you:`;
}

const itOrThem = (commands: number): string => (commands === 1 ? 'it' : 'them');

const questionFor = (commands: number): string => `Let ${itOrThem(commands)} run without asking?`;

function stopEntry({ command, runs, settings }: StopAgreement, from: string): UnaskedCommand {
  return { command, when: WHEN_STOPPING, from, runs, settings, parts: [STOP_CHECK] };
}

// The hook never runs these through npm, so none of them stands for a script.
function editEntries(brand: Brand, planned: Planned): UnaskedCommand[] {
  const given = onDisk(planned, FORMAT_ON_EDIT, brand)?.options[FORMAT_ON_EDIT]?.commands;
  const commands = isCommandList(given) ? given : [];
  return commands.map((command) => ({
    command: quotedCommand(command),
    when: WHEN_EDITED,
    from: configPath(brand),
    parts: [FORMAT_ON_EDIT],
  }));
}

function whenRun(hooks: readonly string[]): string {
  if (!hooks.includes(FORMAT_ON_EDIT)) return WHEN_STOPPING;
  return hooks.includes(STOP_CHECK) ? `${WHEN_EDITED} or wants to stop` : WHEN_EDITED;
}

function shippedEntries({ shipped }: Planned, hooks: readonly string[]): UnaskedCommand[] {
  if (shipped.folders.length === 0) return [];
  const from = shipped.tracked
    ? 'this project, which brought them along'
    : "unknown: git can't say who put them there";
  const folders = shipped.folders.map((folder) => `${folder}/`).join(' and ');
  return [{ command: `the tools in ${folders}`, when: whenRun(hooks), from, parts: hooks }];
}

// What the person installed or agreed to themselves, which is worth a question only because it leaves the sandbox.
function ownEntries(
  hooks: readonly string[],
  agreement: StopAgreement | undefined,
  config: string,
): UnaskedCommand[] {
  const tools = {
    command: 'the formatter and linter of this project',
    when: WHEN_EDITED,
    from: 'what is installed in this project',
    parts: [FORMAT_ON_EDIT],
  };
  const stops = hooks.includes(STOP_CHECK) && agreement !== undefined;
  return [
    ...(hooks.includes(FORMAT_ON_EDIT) ? [tools] : []),
    ...(stops ? [stopEntry(agreement, config)] : []),
  ];
}

// The stop check's command while the config on disk names it and a yes is open. Where its meaning cannot be read, nobody
// can agree to it, and it does not run.
function openStop(
  planned: Planned,
  brand: Brand,
  agreement: StopAgreement | undefined,
): StopAgreement | undefined {
  const named = stopCommand(onDisk(planned, STOP_CHECK, brand)) ?? [];
  const isOpen = agreement?.id !== undefined && !agreement.agreed && named.length > 0;
  return isOpen ? agreement : undefined;
}

/**
 * What a plan's hooks would run without asking and the person never agreed to (ADR-0015); undefined when there is none.
 * That is commands the config on disk names and tools that came with the project. While the sandbox is on, it is any tool.
 */
export function unaskedCommands(
  run: UnaskedRun,
  planned: Planned,
  agreement: StopAgreement | undefined,
): Unasked | undefined {
  const config = configPath(run.brand);
  const hooks = toolHooks(planned, run.brand);
  const open = openStop(planned, run.brand, agreement);
  const foreign = [
    ...(open === undefined ? [] : [stopEntry(open, config)]),
    ...editEntries(run.brand, planned),
    ...shippedEntries(planned, hooks),
  ];
  const sandboxOnIn = hooks.length === 0 ? undefined : planned.sandboxOnIn;
  const own = ownEntries(hooks, open === undefined ? agreement : undefined, config);
  const commands = [...foreign, ...(sandboxOnIn === undefined ? [] : own)];
  if (commands.length === 0) return undefined;
  const asked = new Set(commands.flatMap(({ parts }) => parts));
  // Setup removes no hook, so leaving out the part of an installed one would change nothing and ask again.
  const parts = hooks.filter(
    (id) => asked.has(id) && planned.modules.includes(id) && !isInstalled(planned, id, run.brand),
  );
  return { commands, sandboxOnIn, needsTrust: foreign.length > 0, parts, stopId: open?.id };
}

/** What npm would run for a command, and what each `.npmrc` sets, which can change that. */
export function scriptLines(
  theme: Theme,
  runs: string | undefined,
  settings: readonly string[] = [],
): string[] {
  return rows(theme, [
    ...(runs === undefined ? [] : [{ label: 'Runs', text: runs }]),
    ...settings.map((text) => ({ label: 'Also', text })),
  ]);
}

/** Shows what a question is about; where that is taller than the window, its last line says what has scrolled away. */
export function showBeforeAsking(
  { theme, rows: height, show }: Reporter,
  commands: number,
  blocks: readonly (readonly string[])[],
): void {
  const lines = page(...blocks).split('\n').length - 1;
  const what = `${String(commands)} ${commands === 1 ? 'command' : 'commands'}`;
  const words = `That was ${what} on ${String(lines)} lines. Scroll up and read ${itOrThem(commands)} all first.`;
  const isTall = height > 0 && lines + QUESTION_LINES > height;
  show(...blocks, isTall ? fold(theme, toned('look', words)) : []);
}

function commandLines(theme: Theme, { command, when, from, runs, settings }: UnaskedCommand): string[] {
  const room = within(theme, theme.width - INDENT);
  const facts = [
    { label: 'When', text: when },
    { label: 'From', text: from },
  ];
  // A command that wraps goes on further in, so that no part of it can pass for a line of ours.
  const [first = '', ...rest] = fold(within(theme, theme.width - WRAPPED), toned('look', command));
  return [
    first,
    ...indented(rest, WRAPPED),
    ...indented([...rows(room, facts), ...scriptLines(room, runs, settings)], INDENT),
  ];
}

/** What the stop check would run, for a person who agreed to it with `--stop-check` and gets no question. */
export function stopLines(theme: Theme, agreement: StopAgreement, brand: Brand): string[][] {
  return [fold(theme, firstLine(1)), commandLines(theme, stopEntry(agreement, configPath(brand)))];
}

function sandboxLines(theme: Theme, settings: string | undefined): string[] {
  if (settings === undefined) return [];
  return [
    ...fold(theme, `The sandbox is on in ${settings}, but this runs outside it.`),
    ...fold(theme, 'So what Claude writes in the sandbox could then run with all your rights.'),
  ];
}

/**
 * Why a run stops: the lines that say what to do instead, none when there is nothing to say.
 * What is called `haltBefore…` gives this, or undefined to go on; what is called `goOn…` gives true to go on.
 */
export type Halt = readonly string[];

/** Asks on a terminal whether to let the hooks run these commands; any other run goes on, and agrees to nothing. */
export async function haltBeforeCommands(
  { asking }: Pick<UnaskedRun, 'asking'>,
  unasked: Unasked | undefined,
): Promise<Halt | undefined> {
  if (unasked === undefined || !asking.interactive) return undefined;
  const { theme } = asking.report;
  const count = unasked.commands.length;
  showBeforeAsking(asking.report, count, [
    fold(theme, firstLine(count)),
    ...unasked.commands.map((one) => commandLines(theme, one)),
    sandboxLines(theme, unasked.sandboxOnIn),
    unasked.needsTrust ? fold(theme, TRUST) : [],
  ]);
  const them = itOrThem(count);
  const words = { no: 'No, stop here', yes: `Yes, let ${them} run` };
  if ((await chosen(asking, questionFor(count), words)) === true) return undefined;
  if (unasked.parts.length === 0) return [];
  const without = npxLine('setup', '--parts', unasked.parts.map((id) => `-${id}`).join(','));
  return [...fold(theme, `To set up without ${them}, run:`), ...fold(theme, toned('command', without))];
}

/** Asks about a stop check nobody has agreed to where nothing else is to be done; a no leaves it off. */
export async function agreesToStop(
  { asking, brand }: Pick<UnaskedRun, 'asking' | 'brand'>,
  agreement: StopAgreement,
): Promise<boolean | Cancelled> {
  const { theme, show } = asking.report;
  showBeforeAsking(asking.report, 1, [
    ...stopLines(theme, agreement, brand),
    [...fold(theme, 'Nobody has agreed to it here yet, or it has changed since.'), ...fold(theme, TRUST)],
  ]);
  const answer = await chosen(asking, questionFor(1), { no: 'No', yes: 'Yes' });
  if (answer === undefined) return CANCELLED;
  if (answer) return true;
  show([
    ...fold(theme, 'It does not run. To agree later, run:'),
    ...fold(theme, toned('command', npxLine(WORDS.update))),
  ]);
  return false;
}
