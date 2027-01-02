import type { CommandPurpose, ProjectView } from './stack-profile.js';

/** At most one command for each purpose. */
export type Commands = Readonly<Partial<Record<CommandPurpose, string>>>;

/** The names of recipes, targets, tasks and composer scripts that count, by what each does. */
const NAMES: readonly (readonly [CommandPurpose, readonly string[]])[] = [
  ['build', ['build']],
  ['test', ['test']],
  ['lint', ['lint']],
  ['format', ['format', 'fmt']],
];

/** Each purpose whose name is in `found`, as `<prefix> <name>`. The names are ours, so no project text gets through. */
export function commandsNamed(prefix: string, found: readonly string[]): Commands {
  return Object.fromEntries(
    NAMES.flatMap(([purpose, names]) => {
      const name = names.find((known) => found.includes(known));
      return name === undefined ? [] : [[purpose, `${prefix} ${name}`]];
    }),
  );
}

// A parameter with a default, or one that takes any number of values, may be left out.
const RECIPE =
  /^@?([a-z]+)(?:[ \t]+(?:\*\$?[\w-]+|\$?[\w-]+=(?:'[^'\n]*'|"[^"\n]*"|[\w.-]+)))*[ \t]*:(?!=)/gm;
// `test: FLAGS = x` sets a variable, and `test := x` is one.
const TARGETS = /^([\w./-]+(?:[ \t]+[\w./-]+)*)[ \t]*::?(?![:=])(?![ \t]*[\w-]+[ \t]*[:?+]?=)/gm;
const TASKS = /^tasks:[ \t]*(?:#.*)?$/m;
const TASK = /^["']?([\w:.-]+)["']?:/;
// A task that only other tasks may start, or one that asks for a value.
const CLOSED_TASK = /^ +(?:internal:[ \t]*true|requires:)/m;

const recipes = (text: string): string[] => [...text.matchAll(RECIPE)].map(([, name = '']) => name);

const targets = (text: string): string[] =>
  [...text.matchAll(TARGETS)].flatMap(([, names = '']) => names.split(/[ \t]+/));

function tasks(text: string): string[] {
  const head = TASKS.exec(text);
  if (head === null) return [];
  const below = text.slice(head.index + head[0].length);
  const end = below.search(/^[^\s#]/m);
  const block = end === -1 ? below : below.slice(0, end);
  const lines = block.split('\n');
  const indents = lines.map((line) => /^( +)["'\w]/.exec(line)?.[1]?.length);
  const first = indents.find((indent) => indent !== undefined);
  if (first === undefined) return [];
  const starts = indents.flatMap((indent, at) => (indent === first ? [at] : []));
  return starts
    .map((at, index) =>
      lines
        .slice(at, starts[index + 1])
        .join('\n')
        .slice(first),
    )
    .filter((task) => !CLOSED_TASK.test(task))
    .map((task) => TASK.exec(task)?.[1] ?? '');
}

/** The files a project keeps its own commands in, the first before the next. */
const RUNNERS: readonly (readonly [
  program: string,
  files: readonly string[],
  read: (text: string) => string[],
])[] = [
  ['just', ['justfile', 'Justfile', '.justfile'], recipes],
  ['make', ['GNUmakefile', 'makefile', 'Makefile'], targets],
  ['task', ['Taskfile.yml', 'Taskfile.yaml'], tasks],
];

const firstOf = (files: readonly string[], names: readonly string[]): string | undefined =>
  files.find((name) => names.includes(name));

/** The runner files that count among the names of a root. */
export function runnerFiles(names: readonly string[]): string[] {
  return RUNNERS.flatMap(([, files]) => firstOf(files, names) ?? []);
}

/**
 * The commands of the project's own runner files, such as `make test`.
 * They are read line by line: an included file, a variable or a pattern gives none.
 */
export function runnerCommands(view: ProjectView, names: readonly string[]): Commands {
  const found = RUNNERS.map(([program, files, read]) => {
    const file = firstOf(files, names);
    const text = file === undefined ? undefined : view.read(file);
    return text === undefined ? {} : commandsNamed(program, read(text.replaceAll('\r\n', '\n')));
  });
  return Object.assign({}, ...found.reverse()) as Commands;
}
