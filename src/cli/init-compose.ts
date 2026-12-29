import type { ComposeCatalog, ComposeTool } from '../core/compose-schema.js';
import type { ProjectConfig } from '../core/config-schema.js';
import { UsageError } from '../core/errors.js';
import { quoted } from '../core/text.js';
import type { ExistingConfig } from './init-config.js';
import type { InitFlags, InitRun, Planned } from './init-run.js';
import type { Choice } from './prompts.js';

/** The tools to compose with, as the config's `compose` records them (ADR-0008). */
export type ComposeChoice = ProjectConfig['compose'];

type Answer = 'no' | 'superpowers' | 'speckit' | 'both';

const ANSWERS: Readonly<Record<Answer, ComposeChoice>> = {
  no: { superpowers: false, specKit: false },
  superpowers: { superpowers: true, specKit: false },
  speckit: { superpowers: false, specKit: true },
  both: { superpowers: true, specKit: true },
};
const TOOLS: readonly (keyof ComposeChoice)[] = ['superpowers', 'specKit'];
const QUESTION = 'Add Superpowers or Spec Kit? Nothing is installed without another yes';

/** Reads `--with superpowers,speckit` (#39): either name or both, or undefined when the flag is absent. */
export function composeFlag(value: string | undefined): ComposeChoice | undefined {
  if (value === undefined) return undefined;
  const names = value.split(',').map((name) => name.trim());
  const unknown = names.find((name) => name !== 'superpowers' && name !== 'speckit');
  if (unknown !== undefined) {
    throw new UsageError({
      file: '--with',
      location: '',
      problem: `${quoted(unknown)} is not a tool init offers`,
      hint: 'pass --with superpowers, speckit or superpowers,speckit',
    });
  }
  return { superpowers: names.includes('superpowers'), specKit: names.includes('speckit') };
}

function choices({ superpowers, specKit }: ComposeCatalog): Choice<Answer>[] {
  return [
    { value: 'no', label: 'No' },
    { value: 'superpowers', label: superpowers.name, hint: superpowers.description },
    { value: 'speckit', label: specKit.name, hint: specKit.description },
    { value: 'both', label: 'Both' },
  ];
}

function flaggedCompose(flags: InitFlags, existing: ExistingConfig | undefined): ComposeChoice | undefined {
  const { installSuperpowers = false, installSpecKit = false } = flags;
  const flagged = composeFlag(flags.with);
  if (!installSuperpowers && !installSpecKit) return flagged;
  const { superpowers, specKit } = flagged ?? existing?.config.compose ?? ANSWERS.no;
  return { superpowers: installSuperpowers || superpowers, specKit: installSpecKit || specKit };
}

/**
 * The compose choice init records (#39, ADR-0008): `--with`'s, else, on a terminal while the config has no
 * `compose`, the answer to one select, defaulting to no. Undefined records nothing, so the config's choice stays and
 * `--yes` alone means no, as does `--guided`, which skips the offer; null when the user cancels the question.
 * `--install-superpowers` and `--install-spec-kit` choose their tool and leave the other as `--with` or the config has
 * it.
 */
export async function chooseCompose(
  run: InitRun,
  existing: ExistingConfig | undefined,
): Promise<ComposeChoice | undefined | null> {
  const flagged = flaggedCompose(run.flags, existing);
  if (flagged !== undefined) return flagged;
  const asks = run.asking.interactive && run.flags.guided !== true;
  if (!asks || existing?.raw.compose !== undefined) return undefined;
  const answer = await run.asking.prompter.select(QUESTION, choices(run.session.catalog.compose), 'no');
  return answer === undefined ? null : ANSWERS[answer];
}

function toolSteps(tool: ComposeTool): string[] {
  return [
    `Add ${tool.name}: ${tool.commands.join(', then ')}`,
    ...(tool.warning === undefined ? [] : [tool.warning]),
  ];
}

/**
 * The Next steps lines for each tool the config composes with: its exact commands, then its warning. A tool has none
 * once init installed it, found it installed, or failed and said how to add it.
 */
export function composeSteps(planned: Planned, compose: ComposeCatalog): string[] {
  const chosen = planned.next.config.compose;
  const left = TOOLS.filter((tool) => chosen[tool] && (planned[tool] ?? 'printed') === 'printed');
  return left.flatMap((tool) => toolSteps(compose[tool]));
}
