import { runCommand, SCRIPT_NAMES } from './detect-node.js';
import { TOOL_COMMANDS } from './detect-python.js';
import type { Finding } from './errors.js';
import type { Stack } from './schema-parts.js';
import { type CommandPurpose, PURPOSES, type StackProfile } from './stack-profile.js';
import { quoted } from './text.js';

/** The module that holds the permission presets, the only one that may allow a command (ADR-0023). */
export const PERMISSIONS = 'permissions';
/** The most check commands the relaxed preset allows (ADR-0023, limit 6). */
export const MAX_CHECKS = 8;

// A formatter changes files, so it is no check.
const CHECKS: readonly CommandPurpose[] = PURPOSES.filter((purpose) => purpose !== 'format');
// The package managers whose `run` takes a script here: the others detection knows are interpreters or unknown to
// guard-bash, as `poetry run` is, and it reads what follows `uv run` as a command of its own. Yarn also runs a
// package's program where no script has the name, so update and doctor say when a script is gone.
const MANAGERS = ['npm', 'pnpm', 'yarn'];

/**
 * Every command the relaxed preset may allow (ADR-0023, limits 1 to 4): the check commands that stack detection builds
 * from fixed script names and tools, so no text of a project reaches a rule.
 */
export const CHECK_COMMANDS: readonly string[] = [
  ...MANAGERS.flatMap((manager) =>
    CHECKS.flatMap((purpose) => SCRIPT_NAMES[purpose].map((script) => runCommand(manager, script))),
  ),
  ...TOOL_COMMANDS.filter(([purpose]) => CHECKS.includes(purpose)).map(([, , command]) => command),
];

/** The exact permission rule that lets a check command run without a prompt. */
export function checkRule(command: string): string {
  return `Bash(${command})`;
}

/** The {@link checkRule} of every command in {@link CHECK_COMMANDS}: the only allow rules the kit may ever write. */
export const CHECK_RULES: readonly string[] = CHECK_COMMANDS.map(checkRule);

/** The check commands detection found for the stacks in effect that a rule may allow; one that only watches is none. */
export function detectedChecks(profile: StackProfile, stack: readonly Stack[]): string[] {
  const found = profile.commands.filter(
    (command) =>
      stack.includes(command.stack) && CHECKS.includes(command.purpose) && command.watches !== true,
  );
  return found.map(({ command }) => command).filter((command) => CHECK_COMMANDS.includes(command));
}

/** The first break of ADR-0023's limits 1 to 4 and 6 in a list of commands to allow, with its index as the location. */
export function checksFinding(commands: readonly string[]): Finding | undefined {
  const index = commands.findIndex(
    (command, at) =>
      at >= MAX_CHECKS || !CHECK_COMMANDS.includes(command) || commands.indexOf(command) !== at,
  );
  if (index === -1) return undefined;
  const location = `[${String(index)}]`;
  const command = commands[index] ?? '';
  if (index >= MAX_CHECKS) {
    return { location, problem: `is one more than the ${String(MAX_CHECKS)} allowed`, hint: 'remove one' };
  }
  if (commands.indexOf(command) !== index) {
    return { location, problem: `repeats ${quoted(command)}`, hint: 'list each command once' };
  }
  return {
    location,
    problem: `is ${quoted(command)}, which may not run without a prompt`,
    hint: `remove it: only a check command init detects may, such as ${quoted('npm run test')}`,
  };
}
