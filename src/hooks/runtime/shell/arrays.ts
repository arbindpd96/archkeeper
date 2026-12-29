import { isAssignment } from './syntax.js';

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
