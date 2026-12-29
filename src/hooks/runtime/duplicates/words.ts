/** Hashes text to a 24-bit number (FNV-1a), which keeps the index small. */
export function hashOf(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  }
  return hash >>> 8;
}

/** Hashes a word of a function's name, apart from the same word in its code. */
export function hashOfNameWord(word: string): number {
  return hashOf(`name ${word}`);
}

// Words that say the same thing in a function's name; each stands for the first of its group.
const SYNONYMS = new Map(
  'get fetch load read retrieve find lookup obtain|make create build generate new construct|remove delete drop strip clear erase|is has check validate valid ensure verify assert test can should|to as convert into transform from|format fmt render stringify normalize clean sanitize|parse decode extract|calc calculate compute|str string text|num number count|arr array list items collection|max maximum|min minimum|avg average mean|sum total|dir directory folder|file path filename|msg message notification|err error exception|uniq unique dedupe distinct duplicate|truncate shorten ellipsize|merge combine join concat|sleep delay wait pause|run execute exec invoke call|send notify post emit|setup configure init initialize|save write store persist dump|update set change modify|walk traverse visit|copy clone duplicate|hash checksum digest sha256 md5|page paginate pagination|random rand|config configuration settings options|auth authentication authenticate login|env environment|capitalize capitalise'
    .split('|')
    .flatMap((group) => group.split(' ').map((word, _index, [first = word]) => [word, first] as const)),
);

// Takes off a plural or verb ending, so chunked, chunks and chunk are one word.
function stem(word: string): string {
  if (word.length <= 4 || word.endsWith('ss')) return word;
  return word.replace(/ies$/, 'y').replace(/(?:ify|ing|ed|s)$/, '');
}

/** The words of a function's name in lower case, without endings, words that mean the same as one, none twice. */
export function nameWords(name: string): string[] {
  const words = name
    .replace(/([\p{Ll}\d])(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
    .toLowerCase()
    .split(/[\s_$]+/)
    .filter((word) => word !== '');
  return [...new Set(words.map((word) => SYNONYMS.get(word) ?? SYNONYMS.get(stem(word)) ?? stem(word)))];
}
