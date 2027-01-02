import { exactHash } from '../../../core/hash.js';
import { type CheckKind, kindOf } from './check-kinds.js';

type Joint = '' | '&&' | '||' | ';' | '|' | '&';

/** One command of a line, and what joins it to the next. */
export interface SimpleCommand {
  readonly words: readonly string[];
  readonly after: Joint;
  /** Whether it stands in brackets. */
  readonly grouped: boolean;
}

/** A check that a line runs. */
export interface Check {
  readonly kind: CheckKind;
  readonly words: readonly string[];
  /** Whether it is the only command of the line. */
  readonly alone: boolean;
  /** Whether the line can only pass when this check did. */
  readonly own: boolean;
  /** Whether no command follows it, so that a line which failed did not fail after it. */
  readonly last: boolean;
  /** Whether it stands after `||` or in a condition's branch, so that it may never have run. */
  readonly fallback: boolean;
}

// Each character of a line is in exactly one token. A quote that never closes is `unclear`. A comment starts where a
// word would, and a `&` beside a `>` belongs to a redirection. What `$(…)` runs is not read.
const TOKEN = new RegExp(
  [
    String.raw`\\\n`,
    String.raw`\\(?<escaped>[^])`,
    `'(?<single>[^']*)'`,
    String.raw`"(?<double>[^"\\]*(?:\\[^][^"\\]*)*)"`,
    String.raw`(?<kept>[$<>]\((?:[^()]|\([^()]*\))*\)|\x60[^\x60]*\x60|&>|[<>]&|>\||<<<)`,
    String.raw`(?<joint>&&|\|\||[;|&\n])`,
    String.raw`(?<gap>[ \t\r]+|(?<![^\s;|&])#[^\n]*)`,
    String.raw`(?<unclear><<|["'\\\x60])`,
    String.raw`(?<bracket>[()])`,
    String.raw`(?<plain>[\w./:=@,+%~-]+|[^])`,
  ].join('|'),
  'g',
);

type Groups = Readonly<Record<string, string | undefined>>;

function textOf({ escaped, single, double, kept, plain }: Groups): string | undefined {
  return escaped ?? single ?? double?.replace(/\\(?:\n|(["$\\`]))/g, '$1') ?? kept ?? plain;
}

const HEREDOC = /(?<!<)<<-?[ \t]*(["']?)(\w+)\1/g;
const MOST_HEREDOCS = 50;

// A heredoc's text is no command, so it goes, and the rest of its first line stays. One that never ends stays whole.
function withoutHeredocs(line: string): string {
  let text = line;
  HEREDOC.lastIndex = 0;
  for (let count = 0; count < MOST_HEREDOCS; count += 1) {
    const found = HEREDOC.exec(text);
    if (found === null) break;
    const start = text.indexOf('\n', HEREDOC.lastIndex);
    const end = new RegExp(String.raw`\n[ \t]*${found[2] ?? ''}[ \t]*(?=\n|$)`, 'g');
    end.lastIndex = start;
    if (start === -1 || !end.test(text)) continue;
    text = `${text.slice(0, found.index)}${text.slice(HEREDOC.lastIndex, start)}${text.slice(end.lastIndex)}`;
    HEREDOC.lastIndex = found.index;
  }
  return text;
}

/** Collects the words of a line into its commands. */
class Commands {
  readonly done: SimpleCommand[] = [];
  private words: string[] = [];
  private word: string | undefined;
  private depth = 0;
  private grouped = false;

  add(text: string): void {
    this.word = (this.word ?? '') + text;
  }

  endWord(): void {
    if (this.word !== undefined) this.words.push(this.word);
    this.word = undefined;
  }

  endCommand(after: Joint): void {
    this.endWord();
    if (this.words.length > 0) this.done.push({ words: this.words, after, grouped: this.grouped });
    this.words = [];
    this.grouped = this.depth > 0;
  }

  // False for a bracket that is no group of commands, as in an array, a pattern or a function's name.
  bracket(character: string): boolean {
    const isStart = this.word === undefined && this.words.length === 0;
    if (character === '(' && !isStart) return false;
    this.endWord();
    this.depth += character === '(' ? 1 : -1;
    this.grouped ||= this.depth > 0;
    return this.depth >= 0;
  }

  // A `;` or a line end with no command after it changes no exit code.
  finish(): SimpleCommand[] | undefined {
    this.endCommand('');
    const last = this.done.at(-1);
    if (last?.after === ';') this.done.splice(-1, 1, { ...last, after: '' });
    return this.depth === 0 ? this.done : undefined;
  }
}

/** The commands of a shell line, or undefined when it holds something that only a shell can work out. */
export function simpleCommands(line: string): SimpleCommand[] | undefined {
  const commands = new Commands();
  for (const { groups = {} } of withoutHeredocs(line).matchAll(TOKEN)) {
    const { joint, gap, bracket, unclear } = groups;
    const text = textOf(groups);
    if (unclear !== undefined) return undefined;
    if (bracket !== undefined && !commands.bracket(bracket)) return undefined;
    if (text !== undefined) commands.add(text);
    if (gap !== undefined) commands.endWord();
    if (joint !== undefined) commands.endCommand(joint === '\n' ? ';' : (joint as Joint));
  }
  return commands.finish();
}

const OPENS = /^(?:if|while|until|function)$/;
const CLOSES = /^(?:fi|done|\})$/;

// Whether the commands before one leave it open if it runs: right after `||`, in brackets after one, or in a branch.
function mayNotRun({ grouped }: SimpleCommand, before: readonly SimpleCommand[]): boolean {
  const firsts = before.map(({ words }) => words[0] ?? '');
  const open = firsts.filter((word) => OPENS.test(word)).length;
  const closed = firsts.filter((word) => CLOSES.test(word)).length;
  const isAfterOr = grouped && before.some(({ after }) => after === '||');
  return before.at(-1)?.after === '||' || isAfterOr || open > closed;
}

/**
 * The checks a shell line runs, in order. `extra` holds whole commands that the project counts as tests.
 * This is no guard: where it cannot tell, it finds nothing.
 */
export function checksIn(line: string, extra: readonly string[] = []): Check[] {
  const commands = simpleCommands(line) ?? [];
  return commands.flatMap((command, at): Check[] => {
    const { words, after } = command;
    const kind = kindOf(words, extra);
    if (kind === undefined) return [];
    const own = commands.slice(at).every((one) => one.after === '' || one.after === '&&');
    const fallback = mayNotRun(command, commands.slice(0, at));
    return [{ kind, words, alone: commands.length === 1, own, last: after === '', fallback }];
  });
}

function gitSubcommand([program = '', ...rest]: readonly string[]): string | undefined {
  if (!/(?:^|[\\/])git(?:\.exe)?$/i.test(program)) return undefined;
  // `-C <folder>` and `-c <setting>` take the word after them.
  return rest.find((word, at) => !word.startsWith('-') && !/^-[Cc]$/.test(rest[at - 1] ?? ''));
}

const isCommit = ({ words }: SimpleCommand): boolean => gitSubcommand(words) === 'commit';

/** How many commits a shell line makes with git. One that stands in for another after `||` makes none of its own. */
export function commitsIn(line: string): number {
  const commands = simpleCommands(line) ?? [];
  return commands.filter((command, at) => {
    const start = commands.slice(0, at).findLastIndex(({ after }) => after !== '&&' && after !== '||') + 1;
    const before = commands.slice(start, at);
    return isCommit(command) && !(before.some(isCommit) && mayNotRun(command, before));
  }).length;
}

/** What tells one check from another without its words: 12 characters of their hash. */
export function checkId(words: readonly string[]): string {
  return exactHash(JSON.stringify(words)).slice(0, 12);
}
