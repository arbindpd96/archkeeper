import { type Asking, confirmApply } from './asking.js';
import type { Session } from './context.js';
import { page } from './look/lines.js';
import { inCi } from './look/terminal.js';
import { type Theme, themeFor } from './look/theme.js';
import type { Choice } from './prompts.js';

/**
 * How a command looks where a person reads it. Undefined for a script, which gets the plain report it always got: a
 * pipe, a file, CI, `--yes` and `--json`.
 */
export function screenFor({ context, flags }: Pick<Session, 'context' | 'flags'>): Theme | undefined {
  const { json, yes } = flags();
  const { isScreen, env } = context.terminal;
  return json === true || yes === true || !isScreen || inCi(env) ? undefined : themeFor(context.terminal);
}

/** The question under a plan. */
export interface PlanQuestion {
  /** The command that asks, which the error names where nobody can answer. */
  readonly command: string;
  readonly question: string;
  /** Whether No stands first and is picked, as before something is removed. */
  readonly careful?: boolean;
  /** Every file of the plan, in lines made by the blocks, for the answer that asks for them. */
  readonly everyFile: () => readonly string[];
}

type PlanAnswer = 'yes' | 'no' | 'every';

/** Asks for the yes to a plan, and shows every file before it asks again when the person wants to see them. */
export async function agreesToPlan(
  asking: Asking,
  show: (text: string) => void,
  { command, question, careful = false, everyFile }: PlanQuestion,
): Promise<boolean> {
  if (!asking.interactive) return confirmApply(asking, command);
  const yes: Choice<PlanAnswer> = { value: 'yes', label: 'Yes' };
  const no: Choice<PlanAnswer> = { value: 'no', label: 'No' };
  const both = careful ? [no, yes] : [yes, no];
  const first = careful ? 'no' : 'yes';
  const every: Choice<PlanAnswer> = { value: 'every', label: 'Show every file' };
  const answer = await asking.prompter.select(question, [...both, every], first);
  if (answer !== 'every') return answer === 'yes';
  show(page(everyFile()));
  return (await asking.prompter.select(question, both, first)) === 'yes';
}
