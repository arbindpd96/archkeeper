// Words that say the same thing in a function's name; each stands for the first of its group.
const SYNONYMS = new Map(
  [
    'get fetch load read retrieve find lookup',
    'make create build generate new',
    'remove delete drop strip',
    'is has check validate valid ensure',
    'to as convert into',
    'format fmt render stringify',
    'parse decode',
    'calc calculate compute',
    'str string text',
    'num number',
    'arr array list items',
    'max maximum',
    'min minimum',
    'avg average mean',
    'dir directory folder',
    'msg message',
    'err error',
    'uniq unique dedupe distinct',
    'truncate shorten ellipsize',
    'merge combine',
    'sleep delay wait',
  ].flatMap((group) => {
    const words = group.split(' ');
    return words.map((word): [string, string] => [word, words[0] ?? word]);
  }),
);

// Takes off a plural or verb ending, so chunked, chunks and chunk are one word.
function stem(word: string): string {
  if (word.length <= 4 || word.endsWith('ss')) return word;
  return word.replace(/ies$/, 'y').replace(/(?:ify|ing|ed|s)$/, '');
}

/** The words of a function's name in lower case, without endings, words that mean the same as one, none twice. */
export function nameWords(name: string): string[] {
  const spaced = name
    .replace(/([\p{Ll}\d])(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
    .toLowerCase();
  const words = spaced.split(/[\s_$]+/).filter((word) => word !== '');
  return [...new Set(words.map((word) => SYNONYMS.get(word) ?? SYNONYMS.get(stem(word)) ?? stem(word)))];
}
