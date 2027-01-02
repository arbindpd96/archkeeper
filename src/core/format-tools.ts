import { isLanguageFormatter } from './language-files.js';
import type { Stack } from './schema-parts.js';
import type { StackProfile, Tool } from './stack-profile.js';

/** The stack each tool belongs to: a tool counts only while its stack is in effect. */
export const TOOL_STACK: Readonly<Record<Tool, Stack>> = {
  prettier: 'ts',
  biome: 'ts',
  eslint: 'ts',
  tsc: 'ts',
  vitest: 'ts',
  jest: 'ts',
  ruff: 'python',
  black: 'python',
  mypy: 'python',
  pyright: 'python',
  pytest: 'python',
};

/** The tools format-on-edit runs, as init records them. */
export interface FormatTools {
  /** prettier, else biome, for TS/JS; ruff for Python unless black formats it; then those of the language files. */
  readonly formatters: readonly string[];
  /** eslint for TS/JS and ruff for Python. */
  readonly linters: readonly Tool[];
}

const isTool = (name: string): name is Tool => Object.hasOwn(TOOL_STACK, name);

/**
 * Every detected tool of the stacks in effect, by job and then in the order of that job.
 * A formatter from a language file belongs to no stack, so it always counts.
 */
export function detectedTools(profile: StackProfile, stack: readonly Stack[]): string[] {
  const { formatters, linters, typeCheckers, testRunners } = profile.tools;
  return [...new Set([...formatters, ...linters, ...typeCheckers, ...testRunners])].filter((tool) =>
    isTool(tool) ? stack.includes(TOOL_STACK[tool]) : isLanguageFormatter(tool),
  );
}

/** Picks the tools format-on-edit runs from the detected tools of the stacks in effect. */
export function formatTools(profile: StackProfile, stack: readonly Stack[]): FormatTools {
  const detected = detectedTools(profile, stack);
  const has = (tool: Tool): boolean => detected.includes(tool);
  const scriptFormatter = (['prettier', 'biome'] as const).find(has);
  return {
    formatters: [
      ...(scriptFormatter === undefined ? [] : [scriptFormatter]),
      ...(has('ruff') && !has('black') ? ['ruff'] : []),
      ...detected.filter(isLanguageFormatter),
    ],
    linters: (['eslint', 'ruff'] as const).filter(has),
  };
}
