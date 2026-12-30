import { type Command, TOP_LEVEL } from '../shell/commands.js';
import { hasExpansion } from '../shell/syntax.js';

// A plain command has no reserved word among its operands.
const LISTED =
  /^(?!.* (?:in|if|for|do|while|until|\{) )(?:e?grep|rg)(?: -[ivnclLoqswxhHrEGP]+| -[ABCm] ?\d+| (?:-e )?[^-$`(\s][^$`(\s]*)*$/;
const PATTERN = / -e '|^(?!.* -e )\S+(?: -(?:[ABCm] \d+|\S+))* '/;
const SEARCH = /^(?:e?grep|rg)$/;
// zsh ties `path` to PATH, and keeps its functions, aliases and command paths in arrays.
const SWAPS =
  /\bPATH\b|GREP_(?:OPTIONS|CONFIG)|^(?:alias|hash|enable|path|functions|aliases|commands|BASH_\w+)(?:\+?=|$)|^\w+\[|(?<!\w)_(?!\w)/m;

const textOf = ({ raw }: Command): string =>
  raw.words
    .map(({ text }) => text)
    .concat(raw.redirects, raw.heredocs)
    .join('\n');

/** Tells whether a command may change what a program's name runs: a function, an alias, or a word such as PATH. */
export function maySwapProgram(command: Command): boolean {
  return command.definesFunction || SWAPS.test(textOf(command));
}

/** Tells whether a line may make `grep` run something else, or holds an expansion outside its searches. */
export function mayReplaceSearch(commands: readonly Command[]): boolean {
  return commands.some((command) => {
    const searches = SEARCH.test(command.raw.words[0]?.text ?? '');
    return maySwapProgram(command) || (!searches && hasExpansion(textOf(command)));
  });
}

/** Tells whether grep, egrep or rg can only read the word at `index` as a search pattern (ADR-0023, 4.2). */
export function isSearchPattern({ raw, outer }: Command, index: number): boolean {
  const { words, redirects, heredocs } = raw;
  const word = words[index];
  if (outer !== TOP_LEVEL || !word || word.bare || /\.env/i.test(word.text)) return false;
  // A quoted word may hold blanks, so a mark stands for it; `-`, for an option or an expansion, is never listed.
  const marks = words.map((each) => {
    if (!each.quoted) return each.text;
    if (each.expands || /^-|\$[=~^+[]/.test(each.text)) return '-';
    return each === word ? "'" : '"';
  });
  const shape = marks.join(' ');
  return LISTED.test(shape) && PATTERN.test(shape) && !/[$`(]/.test(redirects.concat(heredocs).join());
}
