import type { Command, Outer } from './commands.js';
import { isAssignment, ShellSyntaxError } from './syntax.js';
import type { RawCommand, Word } from './types.js';
import { commandName } from './wrappers.js';

const MAX_EXPANSIONS = 400;
const MAX_WORDS = 20_000;
const DEFINITION = /^(\w+)(\+?)=\((.*)\)$/s;
// `${a[@]}`, zsh's `$a[@]`, `$@` or `${@}`, or the same with `*`, with only literal text around it; a slice is none.
const REFERENCE = /^([^$`]*)\$(?=[^{]|\{[^}]*[@*]\]?\})\{?(?:(\w+)\[)?[@*]\]?\}?([^$`]*)$/s;
const ARGUMENTS = '@';
// `${a[…]}` and `$a[…]` (zsh), the positional parameters, `${!ref}`, which may refer to an array, and zsh's `${=a}`
// and `${(…)a}`, which split a value: even inside double quotes each may become several words.
const SEVERAL_WORDS = /\$(?:@|\w+\[|\{[~^]*(?:[@!=(]|\w+\[))/;
const ALL_WORDS = /\[@\]|\$\{?@/;

/** Tells whether an array may supply the program a command runs, or a word a runner such as timeout reads before it. */
export function arrayNamesProgram(argv: readonly string[], programIndex: number): boolean {
  const first = argv.findIndex((word) => !isAssignment(word));
  // After a runner such as env, `X="${a[@]}"` is no assignment of the shell's, and becomes several words.
  const several = (word: string): boolean => (isAssignment(word) ? ALL_WORDS : SEVERAL_WORDS).test(word);
  return first !== -1 && argv.slice(first, programIndex + 1).some(several);
}

/** What the expansion needs from the parser. */
export interface Reader {
  /** Builds a command and the ones nested in it. */
  readonly build: (raw: RawCommand, outer: Outer) => Command[];
  /** The words of a `:` command with these arguments. */
  readonly words: (items: string) => Word[];
}

interface Value {
  readonly words: readonly Word[];
  readonly owner: string;
}

interface Reference {
  /** The array's lower-cased name, or ARGUMENTS. */
  readonly name: string;
  readonly before: string;
  readonly after: string;
}

function reference({ text, expands }: Word): Reference | null {
  const found = expands ? REFERENCE.exec(text) : null;
  if (found === null) return null;
  const [, before = '', name = ARGUMENTS, after = ''] = found;
  return { name: name.toLowerCase(), before, after };
}

// The leading `X=…` words are assignments, where an array is joined into one value.
function references(words: readonly Word[]): (Reference | null)[] {
  const program = words.findIndex(({ text }) => !isAssignment(text));
  return words.map((word, index) => (program === -1 || index < program ? null : reference(word)));
}

// The words with each reference to `name` replaced by `items`, which the shell splits again when it is unquoted.
function fill(words: readonly Word[], name: string, items: readonly Word[]): Word[] {
  if (words.length * items.length > MAX_WORDS) throw new ShellSyntaxError('too many expansions');
  const found = references(words);
  return words.flatMap((word, index) => {
    const at = found[index];
    if (at?.name !== name) return [word];
    const { before, after } = at;
    const blank = { ...word, text: '', splits: false, expands: false };
    const parts = items.length === 0 && before + after !== '' ? [blank] : items;
    return parts.map((item, part) => ({
      ...item,
      text: (part === 0 ? before : '') + item.text + (part === parts.length - 1 ? after : ''),
      bare: true,
      splits: item.splits || word.splits,
    }));
  });
}

const isSet = ({ program }: Command): boolean => program === 'set';

// The words a call hands its function; `set -- words` gives the function it is in, or the script, new arguments.
function givenWords(call: Command): Word[] {
  const { words } = call.raw;
  const dashes = isSet(call) ? words.findIndex(({ text }) => text === '--') : -1;
  return words.slice(Math.max(call.programIndex, dashes) + 1);
}

const inOrder = (command: Command): Command[] => [...command.before.flatMap(inOrder), command];

/**
 * Adds the commands a line may run once its arrays and the arguments of its functions are filled in, repeated up to
 * a fixed limit and each placed where it runs. It only adds: a command an array or `"$@"` names still asks.
 */
class Expander {
  private readonly all: Command[];
  private readonly reader: Reader;
  private readonly values = new Map<string, Value[]>();
  private readonly functions: ReadonlySet<string>;
  private readonly calls: Command[] = [];
  private readonly templates: Command[] = [];
  private readonly limit: number;
  private words = 0;

  constructor(commands: readonly Command[], reader: Reader) {
    this.all = [...commands];
    this.reader = reader;
    this.limit = commands.length + MAX_EXPANSIONS;
    this.functions = new Set(commands.filter((c) => c.definesFunction).map(({ program }) => program));
  }

  run(commands: readonly Command[]): Command[] {
    this.each(commands, 'readArrays');
    this.each(this.all, 'expand');
    return commands.flatMap(inOrder);
  }

  // `commands` may grow meanwhile. A command that cannot be read, or that passes the limit, asks.
  private each(commands: readonly Command[], step: 'readArrays' | 'expand'): void {
    for (const command of commands) {
      try {
        this[step](command);
        this.charge(0);
      } catch (error) {
        if (!(error instanceof ShellSyntaxError)) throw error;
        command.arrayProgram = true;
      }
      if (this.pastLimit()) return;
    }
  }

  // Every list of words the line assigns each array, by lower-cased name; `+=` and `a=("${a[@]}" x)` extend the last.
  readArrays({ raw: { words, owner } }: Command): void {
    for (const { text } of words) {
      const found = DEFINITION.exec(text);
      if (found === null) continue;
      const [, name = '', append, items = ''] = found;
      const key = name.toLowerCase();
      const known = this.values.get(key) ?? [];
      const last = known.at(-1)?.words ?? [];
      const added = fill(this.reader.words(items), key, last).slice(1);
      const value = append === '+' ? [...last, ...added] : added;
      this.charge(value.length);
      known.push({ words: value, owner });
      this.values.set(key, known);
    }
  }

  private pastLimit(): boolean {
    return this.words > MAX_WORDS || this.all.length > this.limit;
  }

  private charge(words: number): void {
    this.words += words;
    if (this.pastLimit()) throw new ShellSyntaxError('too many expansions');
  }

  expand(command: Command): void {
    if (command.definesFunction) return;
    const { words, owner } = command.raw;
    if (references(words).some((found) => found?.name === ARGUMENTS)) {
      this.templates.push(command);
      for (const call of this.calls) this.fillArguments(command, call);
      if (owner !== '') return;
    }
    if (this.fillArray(command) || !this.isCall(command)) return;
    this.calls.push(command);
    for (const template of this.templates) this.fillArguments(template, command);
  }

  private isCall(command: Command): boolean {
    return isSet(command) || this.functions.has(command.program);
  }

  private fillArguments(template: Command, call: Command): void {
    const { raw, outer } = template;
    const { owner } = call.raw;
    if (commandName(raw.owner) !== commandName(isSet(call) ? owner : call.program)) return;
    const both = (key: 'redirects' | 'outputs' | 'heredocs'): string[] => [...raw[key], ...call[key]];
    const filled = {
      ...raw,
      words: fill(raw.words, ARGUMENTS, givenWords(call)),
      owner,
      redirects: both('redirects'),
      outputs: both('outputs'),
      heredocs: both('heredocs'),
    };
    const around = {
      assignments: [...outer.assignments, ...call.assignments],
      wrappers: [...outer.wrappers, ...call.wrappers],
      pipes: [...outer.pipes, ...call.pipes],
    };
    this.place(call, filled, around, [...template.subs, ...call.subs]);
  }

  private fillArray(command: Command): boolean {
    const { raw, outer, subs } = command;
    const name = references(raw.words).find((found) => this.values.has(found?.name ?? ''))?.name;
    if (name === undefined) return false;
    const values = [...(this.values.get(name) ?? [])];
    // The array may still be empty where it is used, and the words after it are then the command.
    if (command.arrayProgram || this.isCall(command)) values.push({ words: [], owner: '' });
    for (const { words, owner } of values) {
      // An item `"$@"` stands for the arguments of the function that assigns the array.
      const definer = words.some((word) => reference(word)?.name === ARGUMENTS) ? owner : raw.owner;
      this.place(command, { ...raw, words: fill(raw.words, name, words), owner: definer }, outer, subs);
    }
    return true;
  }

  private place(at: Command, raw: RawCommand, outer: Outer, subs: Command[]): void {
    this.charge(raw.words.length);
    if (raw.words.length === 0) return;
    const made = this.reader.build(raw, outer);
    if (made[0]) made[0].subs = subs;
    at.before.push(...made);
    this.all.push(...made);
  }
}

/** Adds the commands that run through arrays and function arguments to a line's commands (see Expander). */
export function expandCommands(commands: readonly Command[], reader: Reader): Command[] {
  return new Expander(commands, reader).run(commands);
}
