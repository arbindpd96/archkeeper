import { assignmentsOf, hasExpansion, isAssignment, splitAtEquals } from './syntax.js';
import type { PipePosition, RawCommand } from './types.js';

// A name the shell replaces by its value, `$name` or `${name}`, and nothing more.
const NAME = /\$(?:([A-Za-z_]\w*)|\{([A-Za-z_]\w*)\})/g;
// One word: the shell neither splits it nor matches files with it. zsh looks up what starts with `=`.
// A `~` counts only as the home folder, at the start.
const PLAIN = /^(?!=|$)(?:~(?=\/|$))?[\w./:@%+,=-]{0,300}$/;
const MAX_WRITTEN = 32_000;
// The shell sets these itself, or ties them to another name.
const OF_THE_SHELL =
  /^(?:_|(?:OLD)?PWD|argv|status|reply|OPT\w+|match|MAPFILE|FUNCNAME|S?RANDOM|SECONDS|LINENO|BASH\w*|PIPESTATUS|DIRSTACK|GROUPS|\w*path|R?PS\d|R?PROMPT\d?|histchars|psvar|fignore|watch)$/i;
// How words split, names that stand for others, a loop without a keyword that ends it, and another `export`.
const HIDES_NAMES = /\bIFS\b|\$\{[(!]|\{[A-Za-z]\.\.|\brepeat\b|\bexport\s*\(|\bfunction\s+export\b/;
// An escape or a translated string may spell a name, and a quote may end one that the parsed word shows as longer.
const HIDES_IN_QUOTES = /\$['"](?![\s;|&)]|$)|\$\w+["'\\]+\w/;
// Commands that can change any name, a command that is not known, and those that change a name the line does not show.
const SETS_NAMES =
  /^(?:(?:builtin|command|exec|time|noglob|nocorrect|-\S*) )*(?:(?:eval|source|\.|trap|alias|set(?! -[eux]*(?:o pipefail)?$)|(?:un)?setopt|shopt|emulate|enable|sched|fc|z(?:mod|par|reg|for|st)\w+)(?: |$)|(?!\$\w+\/|\$\{\w+\}\/)\S*[$`{]|(?:export|readonly|declare|typeset|local|integer|float|private|unset|read|getopts|mapfile|readarray|let|vared|getln|compgen|sysread|strftime|wait|printf?(?= (?:-\S* )*-\w*v))\b[^]* (?:[-+]\w*[nm]|[^ =]*[$`*?[{]))/;
// A plain use, what stands right behind the letter of an option, or any other word.
const MENTION = /\$(?:(\w+)(?![\w[:])|\{(\w+)\}(?![[:]))|-\w*?[apvV](\w+)|(\w+)/g;

interface Given {
  readonly values: readonly string[];
  /** The place of the loop whose body alone has them, or none. */
  readonly loop: readonly PipePosition[];
}

// How often the text names each name other than by a plain use. A use before that counts as one too many.
// The shell itself gives HOME once.
function mentionsIn(text: string): ReadonlyMap<string, number> {
  const mentions = new Map([['HOME', 1]]);
  for (const [, plain, braced, attached, word = ''] of text.matchAll(MENTION)) {
    const used = plain ?? braced;
    const name = used ?? attached ?? word;
    const count = mentions.get(name) ?? 0;
    if (used === undefined) mentions.set(name, count + 1);
    else if (count === 0) mentions.set(name, 2);
  }
  return mentions;
}

const unquoted = (source: string): string => source.replace(/\\\n|["'\\]/g, '');

const namesAt = (text: string, pattern: RegExp): ReadonlySet<string> =>
  new Set([...text.matchAll(pattern)].map(([, plain, braced]) => plain ?? braced ?? ''));

const replaceNames = (text: string, valueOf: (name: string) => string | undefined): string =>
  text.replace(NAME, (whole, plain?: string, braced?: string) => valueOf(plain ?? braced ?? '') ?? whole);

// The last position of a command is that of the innermost group around it.
function isInside({ pipes }: RawCommand, loop: readonly PipePosition[]): boolean {
  const frame = loop.at(-1);
  const own = pipes[loop.length - 1];
  return frame === undefined || (own?.pipeline === frame.pipeline && own.stage === frame.stage);
}

/** The values that the names of one line surely have. */
class KnownValues {
  private readonly given = new Map<string, Given>();
  private readonly mentions: ReadonlyMap<string, number>;
  private readonly assigned: ReadonlySet<string>;
  private readonly looped: ReadonlySet<string>;

  constructor(source: string) {
    const text = unquoted(source);
    this.mentions = mentionsIn(text);
    this.assigned = namesAt(source, /(?:^|[\s;&])(\w+)=/g);
    this.looped = namesAt(text, /\bfor[ \t]+(\w+)[ \t]+in\b/g);
    this.give('HOME', ['~']);
  }

  give(name: string, values: readonly string[], loop: readonly PipePosition[] = []): void {
    const isSure = this.mentions.get(name) === 1 && !OF_THE_SHELL.test(name);
    const isPlain = values.length > 0 && values.every((value) => PLAIN.test(value));
    if (isSure && isPlain) this.given.set(name, { values, loop });
  }

  /** Takes in what a command surely gives the names of its line. */
  read(raw: RawCommand): void {
    const assignments = raw.sure ? assignmentsOf(raw).map(splitAtEquals) : [];
    for (const [name, value = ''] of assignments) {
      if (this.assigned.has(name)) this.give(name, this.writeOut(value));
    }
    const [name = '', second, ...items] = raw.words.map(({ text }) => text);
    if (second !== 'in' || raw.pipes.length === 1 || !this.looped.has(name)) return;
    const values = items.flatMap((item) => this.writeOut(item));
    this.give(name, values, raw.pipes);
  }

  /** Whether a command may change a name without writing it. */
  mayChange(raw: RawCommand): boolean {
    const words = raw.words.map(({ text }) => text).filter((text) => !isAssignment(text));
    const command = words.join(' ');
    const texts = this.covers(raw, words[0] ?? '') ? this.writeOut(command) : [command];
    return texts.length === 0 || texts.some((text) => SETS_NAMES.test(text));
  }

  /** Whether a line with the values written out hides no name and still names each known one once. */
  isClear(line: string): boolean {
    const text = unquoted(line);
    const mentions = mentionsIn(text);
    return !HIDES_NAMES.test(text) && [...this.given.keys()].every((name) => mentions.get(name) === 1);
  }

  /** Whether every expansion in a text of `raw` is a name with a known value. */
  covers(raw: RawCommand, text: string): boolean {
    const isKnown = ({ loop }: Given): boolean => isInside(raw, loop);
    const rest = replaceNames(text, (name) => {
      const given = this.given.get(name);
      return given && isKnown(given) ? '' : undefined;
    });
    return !hasExpansion(rest);
  }

  /** The text with its names written out, once for each combination of values, or nothing where that is too much. */
  writeOut(text: string): string[] {
    let texts = [text];
    for (const name of namesAt(text, NAME)) {
      const { values } = this.given.get(name) ?? {};
      if (values === undefined) continue;
      if (texts.length * values.length * text.length > MAX_WRITTEN) return [];
      texts = texts.flatMap((one) =>
        values.map((value) => replaceNames(one, (used) => (used === name ? value : undefined))),
      );
    }
    return texts;
  }
}

/**
 * Returns the line with its sure values written out, once for each combination, and marks words without other
 * expansions as `known`. A sure name gets one plain word, once, before every use, or the words of its loop.
 * The line names it nowhere else, and runs nothing that could change it unseen.
 */
export function writtenLines(source: string, raws: readonly RawCommand[], home: string): string[] {
  const isHomePlain = PLAIN.test(home.replaceAll('\\', '/'));
  if (HIDES_IN_QUOTES.test(source) || (!isHomePlain && /~|HOME/.test(source))) return [];
  const known = new KnownValues(source);
  for (const raw of raws) {
    known.read(raw);
    if (known.mayChange(raw)) return [];
  }
  const lines = known.writeOut(source).filter((line) => line !== source);
  if (lines.length === 0 || !lines.every((line) => known.isClear(line))) return [];
  for (const raw of raws) {
    for (const word of raw.words.filter(({ expands, text: own }) => expands && known.covers(raw, own))) {
      word.known = true;
      word.splits = false;
    }
  }
  return lines;
}
