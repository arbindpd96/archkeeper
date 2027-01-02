import { isLanguageFormatter } from './language-files.js';
import type { ModuleManifest } from './manifest-schema.js';
import type { ModuleOptions } from './options.js';
import { type Stack, STACK_NAMES } from './schema-parts.js';

/** A `when` predicate from a manifest: on the module itself or on one of its files. */
export type When = ModuleManifest['when'];

// The reason names the stacks in effect, since a tool of another stack counts as not detected. It leaves the formatters
// of the language files out: where one is missing, so is its language.
function toolsMismatch(
  { tools: wanted, languageFormatters }: NonNullable<When>,
  tools: readonly string[],
  stack: readonly Stack[],
): string | undefined {
  if (wanted === undefined || wanted.some((tool) => tools.includes(tool))) return undefined;
  if (languageFormatters === true && tools.some(isLanguageFormatter)) return undefined;
  const needs =
    wanted.length === 1 ? wanted.join('') : `${wanted.slice(0, -1).join(', ')} or ${wanted.at(-1) ?? ''}`;
  if (stack.length === 0) {
    return `needs ${needs}, and the project stack has no ${Object.values(STACK_NAMES).join(' or ')}`;
  }
  const none = wanted.length === 1 ? 'which was not detected' : 'and none was detected';
  return `needs ${needs}, ${none} for ${stack.map((name) => STACK_NAMES[name]).join(' and ')}`;
}

/** Says why `when.stack` does not hold, or returns undefined when it does; `none` ends the reason without a stack. */
export function stackMismatch(
  when: When,
  stack: readonly Stack[],
  none = 'this project has none',
): string | undefined {
  if (when?.stack === undefined || when.stack.some((name) => stack.includes(name))) return undefined;
  const wanted = when.stack.map((name) => STACK_NAMES[name]).join(' or ');
  if (stack.length === 0) return `needs ${wanted}, and ${none}`;
  return `needs ${wanted}, and the project stack is ${stack.map((name) => STACK_NAMES[name]).join(', ')}`;
}

/** Says why `when` does not hold, or returns undefined when it does; `tools` are the detected ones of `stack`. */
export function whenMismatch(
  when: When,
  stack: readonly Stack[],
  options: ModuleOptions,
  tools: readonly string[],
): string | undefined {
  if (when === undefined) return undefined;
  const missing = stackMismatch(when, stack) ?? toolsMismatch(when, tools, stack);
  if (missing !== undefined) return missing;
  for (const [name, expected] of Object.entries(when.options ?? {})) {
    if (options[name] !== expected) return `needs option ${name} to be ${JSON.stringify(expected)}`;
  }
  return undefined;
}
