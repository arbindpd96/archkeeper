import type { Command } from 'commander';
import { escapeUnprintable } from '../core/text.js';

// It ends the message, so no argument can pass for it: commander puts a quote or a full stop behind each of those.
const SUGGESTION = /\n\(Did you mean (?:one of )?([\w-]+(?:, [\w-]+)*)\?\)$/;

/** Each name that a command or a subcommand had before, with its name of today. */
function renamed(command: Command): (readonly [old: string, now: string])[] {
  return command.commands.flatMap((one) => [
    ...one.aliases().map((old) => [old, one.name()] as const),
    ...renamed(one),
  ]);
}

/** Commander's message about a wrong command line, whose suggestion stands on its own line and names no old name. */
export function usageError(message: string, program: Command): string {
  const text = message.trimEnd();
  const found = SUGGESTION.exec(text);
  if (found === null) return escapeUnprintable(text);
  const today = new Map(renamed(program));
  const names = [...new Set((found[1] ?? '').split(', ').map((name) => today.get(name) ?? name))];
  const meant = `${names.length > 1 ? 'one of ' : ''}${names.join(', ')}`;
  return `${escapeUnprintable(text.slice(0, found.index))}\n(Did you mean ${meant}?)`;
}
