import { expandBraces, tooLarge } from './braces.js';
import { arrayNamesProgram, expandCommands } from './expansions.js';
import { readFindExpression } from './find-expression.js';
import { writtenLines } from './known-values.js';
import { hasExpansion, isShell, SHELL_VALUE_OPTIONS, ShellSyntaxError, splitAtEquals } from './syntax.js';
import type { PipePosition, RawCommand, Word } from './types.js';
import { newCommand, tokenize } from './words.js';
import { WRAPPERS } from './wrapper-specs.js';
import { commandName, unwrap } from './wrappers.js';

const MAX_SCRIPT_DEPTH = 8;
const MAX_ARGV = 4096;
const MAX_SCRIPT_TEXT = 64_000;
const MAX_BRACE_WORK = 1_000_000;
const MAX_ALIAS_ROUNDS = 4;
// A folder from an expansion, then a written-out path: its last part says which program runs.
const PROGRAM_IN_FOLDER = /^\$(?:\w+|\{\w+\})(?:\/[\w.@%+-]+)+$/;

/** One simple command as the guard judges it, with wrappers unwrapped and braces expanded. */
export interface Command {
  /** The lower-cased base name of the program that runs; '' for a bare assignment. */
  readonly program: string;
  readonly args: string[];
  readonly assignments: string[];
  readonly wrappers: string[];
  readonly script: string | null;
  readonly xargsReplace: string | null;
  /** The program's name comes from an expansion, so it may be any program. */
  readonly dynamicProgram: boolean;
  /** The program word comes from an unquoted expansion. */
  readonly splitProgram: boolean;
  /** An array or the positional parameters may supply the program, quoted or not. */
  arrayProgram: boolean;
  /** An argument comes from an unquoted expansion, which may add words at run time. */
  readonly splitArgs: boolean;
  /** For each argument, whether it holds an expansion. */
  readonly expands: boolean[];
  /** For each argument, whether its expansions are names whose values the line surely gives. */
  readonly known: boolean[];
  readonly definesFunction: boolean;
  readonly redirects: string[];
  /** The targets of redirects that write a file. */
  readonly outputs: string[];
  readonly heredocs: string[];
  readonly pipes: PipePosition[];
  /** Commands that substitutions in its words run. */
  subs: Command[];
  /** The commands it may run once its arrays and arguments are filled in. */
  readonly before: Command[];
  /** Its words with braces expanded, and where the program stands among them. */
  readonly raw: RawCommand;
  readonly programIndex: number;
  readonly outer: Outer;
}

/** What a command inherits from the one that runs it. */
export type Outer = Pick<Command, 'assignments' | 'wrappers' | 'pipes'>;
type Charge = (kind: 'text' | 'braces', amount: number) => void;

/** The `outer` of a command written on the line itself, not in a script, an alias or a `find -exec`. */
export const TOP_LEVEL: Outer = { assignments: [], wrappers: [], pipes: [] };

function shellOptionsEnd(args: readonly string[]): number {
  let index = 0;
  for (let arg = args[index]; arg !== undefined && /^[-+]/.test(arg); arg = args[index]) {
    if (arg === '--' || arg === '-') return index + 1;
    index += SHELL_VALUE_OPTIONS.includes(arg) ? 2 : 1;
  }
  return index;
}

function shellScript({ args, heredocs }: Command): string | null {
  const end = shellOptionsEnd(args);
  if (args.slice(0, end).some((option) => /^-[^-]*c/.test(option))) return args[end] ?? '';
  return end >= args.length && heredocs.length > 0 ? heredocs.join('\n') : null;
}

type ScriptReader = (args: readonly string[]) => string;

// The shell code eval, trap and alias run; an alias definition's value is code once the alias is used.
const SCRIPT_PROGRAMS: ReadonlyMap<string, ScriptReader> = new Map<string, ScriptReader>([
  ['eval', (args) => args.join(' ')],
  ['trap', (args) => args[0] ?? ''],
  ['alias', (args) => args.map((definition) => definition.slice(definition.indexOf('=') + 1)).join('\n')],
]);

function innerScript(command: Command): string | null {
  if (command.script !== null) return command.script;
  const read = SCRIPT_PROGRAMS.get(command.program);
  if (read !== undefined) return read(command.args);
  return isShell(command.program) ? shellScript(command) : null;
}

// Brace expansion and nested scripts can multiply the text to inspect, so one budget caps the total work.
function workBudget(): Charge {
  const left = { text: MAX_SCRIPT_TEXT, braces: MAX_BRACE_WORK };
  return (kind, amount) => {
    left[kind] -= amount;
    if (left[kind] < 0) throw new ShellSyntaxError('more nested or expanded text than can be inspected');
  };
}

function expandWords(words: readonly Word[], charge: Charge): Word[] {
  const cost = (amount: number): void => {
    charge('braces', amount);
  };
  const expanded = words.flatMap((word) =>
    expandBraces(word.text, word.braces, cost).map((text) => ({ ...word, text, braces: [] })),
  );
  if (expanded.length > MAX_ARGV) tooLarge();
  return expanded;
}

function normalize(raw: RawCommand, outer: Outer, charge: Charge, specs?: typeof WRAPPERS): Command {
  const words = expandWords(raw.words, charge);
  const argv = words.map(({ text }) => text);
  const { programIndex, argsIndex, ...command } = unwrap(argv, specs);
  const args = words.slice(argsIndex);
  const name = argv[programIndex] ?? '';
  return {
    ...command,
    assignments: [...outer.assignments, ...command.assignments],
    wrappers: [...outer.wrappers, ...command.wrappers],
    dynamicProgram: hasExpansion(name) && !PROGRAM_IN_FOLDER.test(name),
    splitProgram: words[programIndex]?.splits ?? false,
    arrayProgram: !raw.caseSubject && arrayNamesProgram(argv, programIndex),
    splitArgs: args.some(({ splits }) => splits),
    expands: args.map(({ expands }) => expands),
    known: args.map(({ known }) => known === true),
    definesFunction: raw.definesFunction,
    redirects: raw.redirects,
    outputs: raw.outputs,
    heredocs: raw.heredocs,
    pipes: [...raw.pipes, ...outer.pipes],
    subs: [],
    before: [],
    raw: { ...raw, words },
    programIndex,
    outer,
  };
}

function findExecs(command: Command, depth: number, charge: Charge): Command[] {
  const outer = { ...command, wrappers: [...command.wrappers, 'find'] };
  return readFindExpression(command.args).tokens.flatMap((token) => {
    if (typeof token === 'string') return [];
    const start = command.raw.words.length - command.args.length + token.start;
    const words = command.raw.words.slice(start, start + token.exec.length);
    const exec = normalize({ ...newCommand(), words }, outer, charge);
    return [exec, ...nestedCommands(exec, depth + 1, charge)];
  });
}

function nestedCommands(command: Command, depth: number, charge: Charge): Command[] {
  if (depth > MAX_SCRIPT_DEPTH) throw new ShellSyntaxError('shells nested too deeply');
  const script = innerScript(command);
  const nested = script === null ? [] : parseScript(script, command, depth + 1, charge);
  // Rules and a project's own list can name such a runner too, so the line is also judged as it is written.
  const written = normalize(command.raw, command.outer, charge, WRAPPERS);
  if (written.programIndex !== command.programIndex) nested.push(written);
  return command.program === 'find' ? [...nested, ...findExecs(command, depth, charge)] : nested;
}

function parseScript(source: string, outer: Outer, depth: number, charge: Charge): Command[] {
  charge('text', source.length);
  return parseRaws(tokenize(source), outer, depth, charge);
}

function parseRaws(raws: readonly RawCommand[], outer: Outer, depth: number, charge: Charge): Command[] {
  const normalized = new Map(raws.map((raw) => [raw, normalize(raw, outer, charge)]));
  const commands: Command[] = [];
  for (const [raw, command] of normalized) {
    command.subs = raw.subs.flatMap((sub) => normalized.get(sub) ?? []);
    commands.push(command, ...nestedCommands(command, depth, charge));
  }
  return commands;
}

function aliasDefinitions(commands: readonly Command[]): [name: string, value: string][] {
  return commands
    .filter(({ program, definesFunction }) => program === 'alias' && !definesFunction)
    .flatMap(({ args }) => args.filter((arg) => arg.includes('=')))
    .map((definition) => {
      const [name, value = ''] = splitAtEquals(definition);
      return [commandName(name), value];
    });
}

// The use's literal words are quoted again; a word with an expansion keeps its source text, so it still expands.
function withArguments(value: string, { args, expands }: Command): string {
  const words = args.map((arg, index) =>
    expands[index] === true ? arg : `'${arg.replaceAll("'", `'\\''`)}'`,
  );
  return [value, ...words].join(' ');
}

// bash expands an alias defined earlier in a -c or eval string. So a command named like any alias of the line is also
// judged as the alias value with its arguments. After `alias x=rm`, `x -fr /` is `rm -fr /`.
function aliasExpansions(commands: readonly Command[], charge: Charge): Command[] {
  const aliases = aliasDefinitions(commands);
  const expanded: Command[] = [];
  let uses = commands;
  for (let round = 0; round < MAX_ALIAS_ROUNDS && aliases.length > 0 && uses.length > 0; round += 1) {
    uses = uses.flatMap((use) =>
      aliases
        .filter(([name]) => name === use.program && !use.dynamicProgram && !use.definesFunction)
        .flatMap(([, value]) => parseScript(withArguments(value, use), use, 1, charge)),
    );
    expanded.push(...uses);
  }
  return expanded;
}

/**
 * Parses shell source into the simple commands the guard judges. Throws ShellSyntaxError when it cannot.
 * Shell code that a command runs, as `sh -c` does, is parsed too, and inherits the outer assignments, wrappers and
 * pipes. So is what an alias, an array of the line or the arguments of its functions run.
 */
export function parseCommands(source: string, raws = tokenize(source)): Command[] {
  const charge = workBudget();
  const written = parseRaws(raws, TOP_LEVEL, 0, charge);
  const commands = [...written, ...aliasExpansions(written, charge)];
  return expandCommands(commands, {
    build: (raw, outer) => {
      const command = normalize(raw, outer, charge);
      return [command, ...nestedCommands(command, 1, charge)];
    },
    words: (items) => {
      const command = tokenize(`: ${items}`).find(({ words }) => words[0]?.text === ':');
      return expandWords(command?.words ?? [], charge);
    },
  });
}

/**
 * Parses a whole command line, then the same line once more for each combination of the values it surely gives its
 * names, written out. Each has to be judged, since the first says only that such a name is one word.
 */
export function parseLine(source: string, home: string): Command[][] {
  const raws = tokenize(source);
  const lines = writtenLines(source, raws, home);
  return [parseCommands(source, raws), ...lines.map((line) => parseCommands(line))];
}
