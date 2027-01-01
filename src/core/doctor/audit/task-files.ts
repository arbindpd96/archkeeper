/** The programs whose targets doctor looks up, each with the file names it reads, in the order it tries them. */
export const TASK_FILES = {
  make: ['GNUmakefile', 'makefile', 'Makefile'],
  just: ['justfile', 'Justfile', '.justfile'],
} as const;

/** A program from {@link TASK_FILES}. */
export type TaskProgram = keyof typeof TASK_FILES;

// An include, a rule for all else or a target that make works out may define any target.
const MAKE_UNKNOWN = /^(?:-?include|sinclude|load)\s|^\.DEFAULT\s*:|\$\(eval/;
const JUST_UNKNOWN = /^(?:import|mod)\b|^set\s+fallback\b/;
const RECIPE = /^@?([A-Za-z_][\w-]*)/;

// `%.o: %.c` makes only names that end in .o, which no command here is checked for; `build-%` may make many. Word by
// word, since one pattern for the whole line takes the square of its length.
function mayMakeMany(targets: string): boolean {
  return targets.split(/\s+/).some((word) => word.includes('%') && !/[./]/.test(word));
}

// Where a rule has its colon, or -1 in a recipe's line, a comment and a variable.
function ruleColon(line: string): number {
  if (/^(?:\t|\s*#)/.test(line)) return -1;
  const colon = line.indexOf(':');
  const isVariable = line.slice(0, colon).includes('=') || /^:{1,3}=/.test(line.slice(colon, colon + 4));
  return isVariable ? -1 : colon;
}

function makeTargets(lines: readonly string[]): string[] | undefined {
  const targets: string[] = [];
  for (const line of lines) {
    if (MAKE_UNKNOWN.test(line.trimStart())) return undefined;
    const colon = ruleColon(line);
    if (colon === -1) continue;
    const before = line.slice(0, colon).trim();
    if (before.includes('$') || mayMakeMany(before)) return undefined;
    // A phony target needs no rule of its own.
    const named = before === '.PHONY' ? line.slice(colon + 1) : before.replace(/&$/, '');
    // One by one, since a call takes only so many arguments and a line may hold more names.
    for (const name of named.split(/\s+/)) if (name !== '' && !name.startsWith('.')) targets.push(name);
  }
  return targets;
}

function justRecipes(lines: readonly string[]): string[] | undefined {
  if (lines.some((line) => JUST_UNKNOWN.test(line))) return undefined;
  return lines.flatMap((line) => {
    const alias = /^alias\s+([\w-]+)\s*:=/.exec(line)?.[1];
    if (alias !== undefined) return [alias];
    return line.includes(':') ? (RECIPE.exec(line)?.[1] ?? []) : [];
  });
}

/**
 * The names a Makefile or justfile defines, read as text and never run.
 * Undefined where it may define more than its text shows.
 * It may list a few words that are none, so that a target which is there is never called missing.
 */
export function taskNames(program: TaskProgram, text: string): ReadonlySet<string> | undefined {
  const lines = text.replaceAll('\\\n', ' ').split('\n');
  const names = program === 'make' ? makeTargets(lines) : justRecipes(lines);
  return names && new Set(names);
}
