import { npxLine, WORDS } from '../core/command-words.js';
import { fold, toned } from './look/lines.js';
import type { Theme } from './look/theme.js';

/** The pattern of a command of ours in a sentence, with the value of each option that takes one. */
export const OURS =
  `${npxLine()}(?:@latest)?(?: (?:${Object.values(WORDS).join('|')}|import` +
  '|(?:on|off|--(?:agents|parts|permissions|preset|restore|skills|stack)) \\S*[^\\s.,;:)"]|--[\\w-]+|<\\w+>))*';

const COMMAND = new RegExp(
  // Not behind a letter or a slash, where it is a part of a file's name.
  `(?<![\\w./-])"?(${OURS}` + '|git restore [\\w./-]+|claude plugin disable [\\w@.-]+ --scope project)"?',
);

/** A text that ends like a sentence. */
export const sentence = (text: string): string => (/[.!?]$/.test(text) ? text : `${text}.`);

/** A text in which each command has a line of its own, so that a triple click copies nothing else. */
export function commandLines(theme: Theme, text: string): string[] {
  const parts = text.split(COMMAND);
  return parts.flatMap((part, i) => {
    if (i % 2 === 1) return fold(theme, toned('command', part));
    const words = (i === 0 ? part : part.replace(/^[\s.,;]+/, '')).replace(/[\s:]+$/, '');
    if (words === '') return [];
    const said = `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
    if (i === parts.length - 1) return fold(theme, sentence(said));
    return fold(theme, `${said === 'Run' ? 'To go on, run' : said}:`);
  });
}
