import { WORDS } from '../core/command-words.js';
import type { ComposeCatalog, ComposeTool } from '../core/compose-schema.js';
import type { ProjectConfig } from '../core/config-schema.js';
import { quoted } from '../core/text.js';
import { listFlag } from './flags.js';
import type { ExistingConfig } from './project-config.js';
import type { InitRun } from './init-run.js';
import type { Planned } from './run.js';

/** The tools to compose with, as the config's `compose` records them (ADR-0008). */
type ComposeChoice = ProjectConfig['compose'];

const TOOLS: readonly (keyof ComposeChoice)[] = ['superpowers', 'specKit'];

/** Reads `--with superpowers,speckit`: either name or both, or undefined when the flag is absent. */
export function composeFlag(value: string | undefined): ComposeChoice | undefined {
  if (value === undefined) return undefined;
  const names = listFlag('--with', value, ['superpowers', 'speckit'], (unknown) => ({
    problem: `${quoted(unknown)} is not a tool ${WORDS.setup} offers`,
    hint: 'pass --with superpowers, speckit or superpowers,speckit',
  }));
  return { superpowers: names.includes('superpowers'), specKit: names.includes('speckit') };
}

/**
 * The choice of other tools that the flags make and init records (ADR-0008).
 * Undefined records nothing, so the config's choice stays.
 */
export function composeChoice(
  { flags }: Pick<InitRun, 'flags'>,
  existing: ExistingConfig | undefined,
): ComposeChoice | undefined {
  const flagged = composeFlag(flags.with);
  if (flags.installSuperpowers !== true) return flagged;
  return { specKit: false, ...existing?.config.compose, ...flagged, superpowers: true };
}

function toolSteps(tool: ComposeTool): string[] {
  return [
    `Add ${tool.name}: ${tool.commands.join(', then ')}`,
    ...(tool.warning === undefined ? [] : [tool.warning]),
  ];
}

/**
 * The tools the config composes with that the user still has to add.
 * Left out is one that init installed, found installed, or failed to install and said how to add.
 */
export function toolsLeft(planned: Planned, compose: ComposeCatalog): ComposeTool[] {
  const chosen = planned.next.config.compose;
  const left = TOOLS.filter((tool) => chosen[tool] && (planned[tool] ?? 'printed') === 'printed');
  return left.map((tool) => compose[tool]);
}

/** The Next steps lines for each of the {@link toolsLeft}: its exact commands, then its warning. */
export function composeSteps(planned: Planned, compose: ComposeCatalog): string[] {
  return toolsLeft(planned, compose).flatMap(toolSteps);
}
