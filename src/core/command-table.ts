import { PACKAGE_JSON, packageManifest } from './project-manifests.js';
import { endingTest, runCommand, scriptNames } from './detect-node.js';
import { languageCommands } from './language-commands.js';
import { showsTests } from './language-use.js';
import { openView } from './open-view.js';
import { FORMATTER_FILES, isBuiltByMaturin, pythonCommands } from './python-commands.js';
import { type Commands, runnerCommands, runnerFiles } from './runner-files.js';
import type { Stack } from './schema-parts.js';
import {
  type CommandPurpose,
  type Language,
  type ProjectView,
  PURPOSES,
  type StackProfile,
} from './stack-profile.js';

/** A command that the setup names for Claude. Nothing here ever runs one or lets one run unasked (ADR-0023). */
export interface NamedCommand {
  readonly purpose: CommandPurpose;
  readonly command: string;
  /** Whose command it is, where several languages have commands and one is neither JavaScript nor Python. */
  readonly language?: Language;
  /** Set when it keeps watching the files and never ends by itself. */
  readonly watches?: true;
}

/** Script names that count where the usual ones are missing. They are not in SCRIPT_NAMES, whose commands may run. */
const MORE_SCRIPTS: readonly (readonly [CommandPurpose, readonly string[]])[] = [
  ['lint', ['eslint', 'check:lint']],
  ['format', ['prettier', 'prettify']],
];

function detected(profile: StackProfile, stack: Stack, isWatching = false): Commands {
  const own = profile.commands.filter(
    (command) => command.stack === stack && (command.watches === true) === isWatching,
  );
  return Object.fromEntries(own.map(({ purpose, command }) => [purpose, command]));
}

function moreScripts({ packageManager }: StackProfile, view: ProjectView): Commands {
  if (packageManager === null) return {};
  const scripts = packageManifest(view.read(PACKAGE_JSON) ?? '')?.scripts;
  const names = scriptNames(scripts);
  const found = MORE_SCRIPTS.map(
    ([purpose, known]) => [purpose, known.find((name) => names.has(name))] as const,
  );
  return Object.fromEntries(
    [...found, ['test', endingTest(scripts)] as const].flatMap(([purpose, script]) =>
      script === undefined ? [] : [[purpose, runCommand(packageManager, script)]],
    ),
  );
}

/** A language of the project with its commands. */
interface Part {
  readonly language: Language;
  /** The stack that must be in effect for it, where it has one. */
  readonly stack?: Stack;
  /** What goes before a runner file. */
  readonly own: Commands;
  /** What counts only where no runner file has the purpose. */
  readonly later: Commands;
}

const without = (commands: Commands, taken: Commands): Commands =>
  Object.fromEntries(Object.entries(commands).filter(([purpose]) => !Object.hasOwn(taken, purpose)));

const provesTest = ({ own, later }: Part): boolean => (own.test ?? later.test) !== undefined;

// A language that proves no test stands beside one that does: a Gemfile that only brings a tool, beside a tested app.
// JavaScript and Python never push each other aside, since a site often has the one without tests.
function isSide(part: Part, all: readonly Part[]): boolean {
  if (provesTest(part)) return false;
  return all.some((other) => provesTest(other) && (part.stack === undefined || other.stack === undefined));
}

// A script is the project's own word, so only its runner file goes before it. Other commands fill what is still open.
const sideCommands = ({ stack, own, later }: Part, runner: Commands, taken: Commands): Commands =>
  stack === 'ts' ? without({ ...later, ...own }, runner) : without({ ...later, ...own }, taken);

// Where maturin builds a Python package with tests, Rust is its inside. Without Python tests, Rust is the main language.
function withoutInnerRust(parts: readonly Part[], view: ProjectView): Part[] {
  const isInner =
    parts.some((part) => part.language === 'python' && provesTest(part)) && isBuiltByMaturin(view);
  return parts.filter((part) => !isInner || part.language !== 'rust');
}

// A Cargo.toml beside an app with tests may hold one part that a script of the project builds in its own way.
function withoutUnused(parts: readonly Part[], view: ProjectView): Part[] {
  const isTested = parts.some((part) => part.stack !== undefined && provesTest(part));
  return parts.filter((part) => !isTested || part.stack !== undefined || showsTests(view, part.language));
}

function partsOf(profile: StackProfile, stack: readonly Stack[], view: ProjectView): Part[] {
  const script = profile.languages.find((language) => language === 'typescript' || language === 'javascript');
  const node = {
    own: { ...moreScripts(profile, view), ...detected(profile, 'ts') },
    // A `make test` that ends is worth more than a script that never does.
    later: detected(profile, 'ts', true),
  };
  const all: Part[] = [
    ...(script === undefined ? [] : [{ language: script, stack: 'ts' as const, ...node }]),
    ...(profile.stack.includes('python')
      ? [
          {
            language: 'python' as const,
            stack: 'python' as const,
            ...pythonCommands(view, profile.pythonManager, detected(profile, 'python')),
          },
        ]
      : []),
    ...languageCommands(view).map(({ language, commands }) => ({ language, own: {}, later: commands })),
  ];
  const inEffect = all.filter((part) => part.stack === undefined || stack.includes(part.stack));
  return withoutUnused(withoutInnerRust(inEffect, view), view);
}

const rowsOf = (commands: Commands, language?: Language): NamedCommand[] =>
  PURPOSES.flatMap((purpose) => {
    const command = commands[purpose];
    return command === undefined
      ? []
      : [{ purpose, command, ...(language === undefined ? {} : { language }) }];
  });

// The stop check refuses a wrapper in the project and every runner that goes through a shell (ADR-0015).
const STOP_CHECK_RUNS = /^(?:cargo|dotnet|go|gradle|mvn|zig) /;

const STOP_CHECK_REFUSES = /^(?:just|make) /;

/** A language's own test command, and the `make test` or `just test` beside it, which the stop check refuses. */
export interface LanguageTest {
  readonly command: string;
  readonly refused: string | undefined;
}

/**
 * The one test command that a language's own files prove and the stop check can run, beside a runner file too.
 * Two test commands give none, since neither is clearly the project's.
 */
export function languageTest(
  profile: StackProfile,
  stack: readonly Stack[],
  view: ProjectView,
): LanguageTest | undefined {
  const open = openView(view);
  const tests = partsOf(profile, stack, open).flatMap(({ own, later }) => own.test ?? later.test ?? []);
  const [command = ''] = tests;
  if (tests.length !== 1 || !STOP_CHECK_RUNS.test(command)) return undefined;
  const runner = runnerCommands(open, open.list('')).test ?? '';
  return { command, refused: STOP_CHECK_REFUSES.test(runner) ? runner : undefined };
}

/** The files among a root's names that only help to name a command. */
export function helpingFiles(names: readonly string[]): string[] {
  return [...runnerFiles(names), ...FORMATTER_FILES.filter((file) => names.includes(file))];
}

/**
 * The commands AGENTS.md names, for the stacks in effect.
 * What detection finds comes first, then the project's own runner file, then the files of each other language.
 * A file that may not be read gives none. The table in docs/features.md shows what six projects get, and why.
 */
export function namedCommands(
  profile: StackProfile,
  stack: readonly Stack[],
  view: ProjectView,
): NamedCommand[] {
  const open = openView(view);
  const parts = partsOf(profile, stack, open);
  const main = parts.filter((part) => !isSide(part, parts));
  const own = Object.assign({}, ...main.map((part) => part.own)) as Commands;
  const runner = without(runnerCommands(open, open.list('')), own);
  const taken = Object.assign({}, runner, own, ...main.map((part) => part.later)) as Commands;
  const commandsOf = (part: Part): Commands =>
    main.includes(part) ? { ...without(part.later, runner), ...part.own } : sideCommands(part, runner, taken);
  const found = parts
    .map((part) => ({ ...part, commands: commandsOf(part) }))
    .filter(({ commands }) => Object.keys(commands).length > 0);
  const isMixed = found.length > 1;
  // `npm run test` beside `pytest` needs no name, and each name costs tokens in every session.
  const isNamed = isMixed && found.some((part) => part.stack === undefined);
  const watching = Object.values(detected(profile, 'ts', true));
  const rows = [
    ...found.flatMap(({ language, commands }) => rowsOf(commands, isNamed ? language : undefined)),
    ...rowsOf(runner),
  ].map((row) => (watching.includes(row.command) ? { ...row, watches: true as const } : row));
  return isMixed ? rows : PURPOSES.flatMap((purpose) => rows.filter((row) => row.purpose === purpose));
}
