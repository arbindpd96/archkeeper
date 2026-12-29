/** The programs whose targets doctor looks up, each with the file names it reads, in the order it tries them. */
export const TASK_FILES = {
  make: ['GNUmakefile', 'makefile', 'Makefile'],
  just: ['justfile', 'Justfile', '.justfile'],
} as const;

/** A program from {@link TASK_FILES}. */
export type TaskProgram = keyof typeof TASK_FILES;

// An include, a rule for all else or a target that make works out may define any target.
const MAKE_UNKNOWN = /^(?:-?include|sinclude|load)\s|^\.DEFAULT\s*:|\$\(eval/;
// `%.o: %.c` makes only names that end in .o, which no command here is checked for; `build-%` may make many.
const ANY_NAME = /(?:^|\s)[^\s./]*%[^\s./]*(?=\s|$)/;
const JUST_UNKNOWN = /^(?:import|mod)\b|^set\s+fallback\b/;
const RECIPE = /^@?([A-Za-z_][\w-]*)/;

function makeTargets(lines: readonly string[]): string[] | undefined {
  const targets: string[] = [];
  for (const line of lines) {
    if (MAKE_UNKNOWN.test(line.trimStart())) return undefined;
    const colon = line.startsWith('\t') || line.trimStart().startsWith('#') ? -1 : line.indexOf(':');
    if (colon === -1) continue;
    const before = line.slice(0, colon).trim();
    if (before.includes('=')) continue;
    if (before.includes('$') || ANY_NAME.test(before)) return undefined;
    // A phony target needs no rule of its own.
    const named = before === '.PHONY' ? line.slice(colon + 1) : before.replace(/&$/, '');
    targets.push(...named.split(/\s+/).filter((name) => name !== ''));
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
 * The names a Makefile or justfile defines, read as text and never run, or undefined where it may define more than
 * its text shows. It may list a few words that are none, so that a target which is there is never called missing.
 */
export function taskNames(program: TaskProgram, text: string): ReadonlySet<string> | undefined {
  const lines = text.replaceAll('\\\n', ' ').split('\n');
  const names = program === 'make' ? makeTargets(lines) : justRecipes(lines);
  return names && new Set(names);
}
