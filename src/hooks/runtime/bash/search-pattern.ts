import { type Command, TOP_LEVEL } from '../shell/commands.js';

const LISTED = /^(?:e?grep|rg)(?: -[ivnclLoqswxhHrEGP]+| -[ABCm] ?\d+| (?:-e )?[^-$`(\s][^$`(\s]*)*$/;
const PATTERN = / -e '|^(?!.* -e )\S+(?: -(?:[ABCm] \d+|\S+))* '/;
// zsh ties `path` to PATH, and keeps its functions, aliases and command paths in arrays.
const SWAPS =
  /\bPATH\b|GREP_(?:OPTIONS|CONFIG)|^(?:alias|hash)$|^(?:path|functions|aliases|commands)\+?=|^\w+\[/m;

/** Tells whether a line may make `grep` run something else: a function, an alias, or a word such as PATH. */
export function mayReplaceSearch(commands: readonly Command[]): boolean {
  return commands.some(({ dynamicProgram, definesFunction, raw }) => {
    const texts = raw.words.map(({ text }) => text).concat(raw.redirects, raw.heredocs);
    return definesFunction || dynamicProgram || SWAPS.test(texts.join('\n'));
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
    if (each.expands || each.text.startsWith('-')) return '-';
    return each === word ? "'" : '"';
  });
  const shape = marks.join(' ');
  return LISTED.test(shape) && PATTERN.test(shape) && !/[$`(]/.test(redirects.concat(heredocs).join());
}
