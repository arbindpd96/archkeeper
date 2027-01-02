import { type Asking, confirmApply, type YesOrNo } from './asking.js';
import type { Session } from './context.js';
import { badge } from './look/blocks.js';
import { fold, page, shortened, toned } from './look/lines.js';
import { inCi } from './look/terminal.js';
import { type Theme, themeFor } from './look/theme.js';
import type { Choice } from './prompts.js';
import { reporterFor } from './reporter.js';

/**
 * How a command looks where a person reads it, who may have said `--yes`: that only leaves the questions out.
 * Undefined for a pipe, a file, CI, a dumb terminal and `--json`, which get the plain report they always got.
 */
export function screenFor({ context, flags }: Pick<Session, 'context' | 'flags'>): Theme | undefined {
  const { isScreen, env } = context.terminal;
  const isPlain = flags().json === true || !isScreen || env.TERM === 'dumb' || inCi(env);
  return isPlain ? undefined : themeFor(context.terminal);
}

interface Told {
  /** What a script gets; left out where only a person can come to this point. */
  readonly lines?: readonly string[];
  readonly page: (theme: Theme) => string;
}

/** Says one thing to whoever reads along, by {@link screenFor}: a page to a person, lines to a script. */
export function tell(session: Pick<Session, 'context' | 'flags'>, { lines = [], page: pageIn }: Told): void {
  const theme = screenFor(session);
  const { context, flags } = session;
  if (theme !== undefined) context.output.stdout(pageIn(theme));
  else for (const line of lines) reporterFor(context, flags()).say(line);
}

const LONGEST_FOLDER = 24;

/** The name of the project's folder, short enough for a title. */
export function shortFolder(theme: Theme, folder: string): string {
  return shortened(theme, folder, LONGEST_FOLDER);
}

/** Where the backup of a run is, or nothing where it made none. */
export function backupLine(theme: Theme, backup: string | undefined): string[] {
  return backup === undefined ? [] : fold(theme, ['The files as they were: ', toned('strong', backup)]);
}

/** What a person gets who stopped a command before it wrote anything. */
export function stoppedPage(theme: Theme): string {
  return page(fold(theme, badge(theme, 'note', 'Stopped. Nothing was written.')));
}

/** A text, and the commands in it in their order, each whole as it is typed. */
export interface Said {
  readonly text: string;
  readonly run?: readonly string[];
}

/** A text that ends like a sentence. */
export const sentence = (text: string): string => (/[.!?]$/.test(text) ? text : `${text}.`);

const capital = (words: string): string => `${words.charAt(0).toUpperCase()}${words.slice(1)}`;

/** A text in which each command has a line of its own, so that a triple click copies nothing else. */
export function commandLines(theme: Theme, { text, run = [] }: Said): string[] {
  const lines: string[] = [];
  let rest = text;
  for (const command of run) {
    const [before = '', ...after] = rest.split(command);
    if (after.length === 0) continue;
    const words = before.replace(/[\s:"]+$/, '');
    if (words !== '') lines.push(...fold(theme, `${words === 'run' ? 'To go on, run' : capital(words)}:`));
    lines.push(...fold(theme, toned('command', command)));
    rest = after.join(command).replace(/^["\s.,;]+/, '');
  }
  const end = rest.replace(/[\s:]+$/, '');
  return end === '' ? lines : [...lines, ...fold(theme, sentence(capital(end)))];
}

/** The question under a plan. */
export interface PlanQuestion {
  /** The command that asks, which the error names where nobody can answer. */
  readonly command: string;
  readonly question: string;
  /** Whether No stands first and is picked, as before something is removed. */
  readonly careful?: boolean;
  /** The two answers where they say what they do, each with its Yes or No in front. */
  readonly words?: YesOrNo;
  /** Every file of the plan, in lines made by the blocks, for the answer that asks for them. */
  readonly everyFile: () => readonly string[];
}

type PlanAnswer = 'yes' | 'no' | 'every';

/** Asks for the yes to a plan, and shows every file before it asks again when the person wants to see them. */
export async function agreesToPlan(
  asking: Asking,
  show: (text: string) => void,
  { command, question, careful = false, words = { no: 'No', yes: 'Yes' }, everyFile }: PlanQuestion,
): Promise<boolean> {
  if (!asking.interactive) {
    const isYes = await confirmApply(asking, command);
    // The question parts the plan from how it ended, and here an empty line does.
    show('\n');
    return isYes;
  }
  const yes: Choice<PlanAnswer> = { value: 'yes', label: words.yes };
  const no: Choice<PlanAnswer> = { value: 'no', label: words.no };
  const both = careful ? [no, yes] : [yes, no];
  const first = careful ? 'no' : 'yes';
  const every: Choice<PlanAnswer> = { value: 'every', label: 'Show every file' };
  const answer = await asking.prompter.select(question, [...both, every], first);
  if (answer !== 'every') return answer === 'yes';
  show(page(everyFile()));
  return (await asking.prompter.select(question, both, first)) === 'yes';
}
