import {
  type FunctionCode,
  isOneOf,
  isOp,
  type Language,
  MEMBER,
  seek,
  setOf,
  type Token,
} from './functions.js';

/** What the index keeps of a function: the hashed words of its name and the hashed things it uses. */
export interface Keys {
  readonly nameKeys: readonly number[];
  /** The properties, outside functions and literal values it uses, none twice. */
  readonly useKeys: readonly number[];
}

/** What the duplicate checker compares of a function, each word or token as a hash. */
export interface Profile extends Keys {
  /** Pairs of neighbouring tokens, with every local name and every string alike. */
  readonly shape: readonly number[];
  /** What {@link Keys.useKeys} holds, as often as the function uses it. */
  readonly uses: readonly number[];
}

/** Whether a function says enough to be compared: a one-line wrapper or getter looks like every other. */
export function isComparable({ shape, useKeys }: Profile): boolean {
  return shape.length >= 5 && useKeys.length >= 2;
}

/** Hashes text to a 24-bit number (FNV-1a), which keeps the index small. */
export function hashOf(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  }
  return hash >>> 8;
}

const singular = (word: string): string => word.replace(/(?<=\w{3}[^s])s$/, '');
// A word's first five letters without a plural's s, so memo and memoize, or config and configuration, are nearly one.
const stem = (word: string): string => singular(word).slice(0, 5);

// Words that would otherwise count for a group below by their first five letters, such as country for count.
const ALONE = 'country extra confirm transaction transfer changelog optional';
// Words that say the same thing in a function's name; each stands for the first of its group.
const SAME_MEANING = [
  'get fetch load read retrieve find lookup obtain query',
  'make create build generate new construct',
  'remove delete drop strip clear erase',
  'is has check validate ensure verify assert test can should',
  'to as convert into transform from',
  'format fmt render stringify normalize clean sanitize',
  'parse decode extract',
  'calculate compute',
  'str string text',
  'num number count',
  'arr array list items collection',
  'avg mean',
  'sum total',
  'dir folder',
  'file path',
  'msg notification',
  'err exception',
  'uniq dedupe distinct duplicate',
  'truncate shorten ellipsize',
  'merge combine join concat',
  'sleep delay wait pause',
  'run execute invoke call',
  'send notify post emit mail',
  'setup init',
  'save write store persist dump',
  'update set change modify',
  'walk traverse visit',
  'copy clone',
  'hash checksum digest',
  'config settings options',
  'auth login',
];
const SYNONYMS = new Map(
  [...ALONE.split(' '), ...SAME_MEANING].flatMap((group) =>
    group.split(' ').map((word, _index, [first = word]) => [word, first] as const),
  ),
);
// The same by stem, for other forms of a word. Listed words can share one, such as check and checksum: the last has it.
const STEMS = new Map([...SYNONYMS].map(([word, first]) => [stem(word), first]));

// The words of a function's name in lower case, shortened, words that mean the same as one, none twice.
function nameWords(name: string): string[] {
  const words = name
    .replace(/([\p{Ll}\d])(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
    .toLowerCase()
    .match(/[^\s_$]+/g);
  return [
    ...new Set(words?.map((word) => SYNONYMS.get(singular(word)) ?? STEMS.get(stem(word)) ?? stem(word))),
  ];
}

/** Hashes the words of a function's name, or words as they stand in names, apart from the same words in its code. */
export function nameKeysOf(name: string): number[] {
  return nameWords(name).map((word) => hashOf(`name ${word}`));
}

type Tokens = readonly Token[];

function wordsOf(tokens: Tokens): string[] {
  return tokens
    .filter((token, index) => token.kind === 'word' && !isOneOf(tokens[index - 1], MEMBER))
    .map((token) => token.text);
}

// The most tokens looked at for one declaration's names, so no body makes each of its declarations scan all the rest.
const NEAR = 100;

// The words from `from` to the first token outside brackets that `ends` takes.
function wordsTo(tokens: Tokens, from: number, ends: (token: Token) => boolean): string[] {
  const near = tokens.slice(from, from + NEAR);
  return wordsOf(near.slice(0, seek(near, 0, ends)));
}

// The parameters of the arrow function whose `=>` is at `arrow`.
function arrowParams(tokens: Tokens, arrow: number): Tokens {
  let depth = 0;
  for (let index = arrow - 1; index >= arrow - NEAR; index -= 1) {
    if (isOp(tokens[index], ')')) depth += 1;
    if (isOp(tokens[index], '(')) depth -= 1;
    if (depth === 0) return tokens.slice(index, arrow);
  }
  return [];
}

const JS_DECLARES = setOf('const let var catch');
const JS_NAME_ENDS = setOf('= : ; {');
const PY_ASSIGNS = setOf('= :=');
const NOT_ASSIGNED = setOf('( , .');

function jsLocalsAt(tokens: Tokens, index: number): string[] {
  const token = tokens[index];
  if (isOp(token, '=>')) return wordsOf(arrowParams(tokens, index));
  if (token?.kind !== 'word' || !JS_DECLARES.has(token.text)) return [];
  return isOp(tokens[index + 1], '{')
    ? wordsTo(tokens, index + 2, (next) => isOp(next, '}'))
    : wordsTo(tokens, index + 1, (next) => isOneOf(next, JS_NAME_ENDS) || /^(?:of|in)$/.test(next.text));
}

function pyLocalsAt(tokens: Tokens, index: number): string[] {
  const token = tokens[index];
  if (token?.kind !== 'word') return [];
  if (token.text === 'for') return wordsTo(tokens, index + 1, (next) => next.text === 'in');
  if (token.text === 'lambda') return wordsTo(tokens, index + 1, (next) => isOp(next, ':'));
  if (token.text === 'as') return wordsOf(tokens.slice(index + 1, index + 2));
  // A word before `=` right after a bracket, comma or dot is a keyword argument or an attribute.
  const assigned = isOneOf(tokens[index + 1], PY_ASSIGNS) && !isOneOf(tokens[index - 1], NOT_ASSIGNED);
  return assigned ? [token.text] : [];
}

// Tokens that differ between two ways to write the same code.
const DROPPED = setOf(
  '; , ( ) { } : -> => const let var await async return function def pass as string number boolean unknown void any never str int bool',
);
const KEYWORDS = setOf(
  'if else elif for while do switch case default break continue try catch except finally raise throw new typeof instanceof in of is not and or lambda with yield from import global nonlocal del assert this self null undefined None true false True False',
);
const SAME = new Map(
  '=== ==,!== !=,and &&,or ||,not !'.split(',').map((pair) => pair.split(' ') as [string, string]),
);

/** A token as the shape has it, then what it uses from outside the function, if anything. */
type Read = readonly [shape: string, use?: string];

function readWord(text: string, locals: ReadonlySet<string>): Read {
  if (locals.has(text)) return ['$'];
  const shape = SAME.get(text) ?? text;
  return KEYWORDS.has(text) ? [shape] : [shape, text];
}

function readToken({ kind, text }: Token, isProperty: boolean, locals: ReadonlySet<string>): Read[] {
  if (kind === 'string') return [text === '' ? ['"'] : ['"', `"${text}`]];
  if (kind === 'number' || (isProperty && kind === 'word')) return [[text, text]];
  if (DROPPED.has(text)) return [];
  return [kind === 'op' ? [SAME.get(text) ?? text] : readWord(text, locals)];
}

/** Reads what is compared of a function, so that new names for its locals and another layout change nothing. */
export function profileOf({ name, params, body }: FunctionCode, language: Language): Profile {
  const localsAt = language === 'js' ? jsLocalsAt : pyLocalsAt;
  // Its parameters and variables, which another author would name differently, and its own name: one that calls itself
  // does so under whatever name it has.
  const locals = new Set([name, ...wordsOf(params), ...body.flatMap((_, index) => localsAt(body, index))]);
  const read = body.flatMap((token, index) => readToken(token, isOneOf(body[index - 1], MEMBER), locals));
  const uses = read.flatMap(([, use]) => (use === undefined ? [] : hashOf(use)));
  return {
    nameKeys: nameKeysOf(name),
    shape: read.map(([shape], index) => hashOf(`${shape} ${read[index + 1]?.[0] ?? ''}`)),
    uses,
    useKeys: [...new Set(uses)],
  };
}
