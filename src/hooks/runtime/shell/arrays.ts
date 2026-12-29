import { isAssignment } from './syntax.js';

// `${a[…]}` and `$a[…]` (zsh), the positional parameters, `${!ref}`, which may refer to an array, and zsh's `${=a}`
// and `${(…)a}`, which split a value: even inside double quotes each may become several words.
const SEVERAL_WORDS = /\$(?:@|\w+\[|\{[~^]*(?:[@!=(]|\w+\[))/;
const DEFINITION = /^(\w+)(\+?)=\((.*)\)$/s;
const WHOLE_ARRAY = /^\$\{?(\w+)\[[@*]\]\}?$/;

/** Tells whether an array may supply the program a command runs, or a word a runner such as timeout reads before it. */
export function arrayNamesProgram(argv: readonly string[], programIndex: number): boolean {
  return argv.slice(0, programIndex + 1).some((word) => !isAssignment(word) && SEVERAL_WORDS.test(word));
}

/** The lower-cased name of the array a program word expands whole, as in `"${a[@]}"`, or undefined. */
export function wholeArray(program: string): string | undefined {
  return WHOLE_ARRAY.exec(program)?.[1]?.toLowerCase();
}

/** Every list of words, as shell source, that the assignments among `words` give each array, by lower-cased name. */
export function arrayValues(words: readonly string[]): ReadonlyMap<string, readonly string[]> {
  const values = new Map<string, string[]>();
  for (const word of words) {
    const [, name = '', append = '', items = ''] = DEFINITION.exec(word) ?? [];
    if (name === '') continue;
    const known = values.get(name.toLowerCase()) ?? [];
    const before = append === '' ? '' : `${known.at(-1) ?? ''} `;
    values.set(name.toLowerCase(), [...known, before + items]);
  }
  return values;
}
