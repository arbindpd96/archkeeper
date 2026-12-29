import type { FunctionCode } from './functions.js';
import { localNames } from './locals.js';
import { nameWords } from './name-words.js';
import { isOneOf, type Language, MEMBER, type Token } from './tokens.js';

/** What the duplicate checker compares of a function, each word or token as a hash. */
export interface Profile {
  /** The words of its name. */
  readonly nameKeys: readonly number[];
  /** Pairs of neighbouring tokens, with every local name and every string alike. */
  readonly shape: readonly number[];
  /** The properties, outside functions and literal values it uses, as often as it does. */
  readonly uses: readonly number[];
  /** {@link uses} with none twice. */
  readonly useKeys: readonly number[];
  /** The words its code uses, as {@link nameKeys} hashes them. */
  readonly subjects: ReadonlySet<number>;
}

const words = (text: string): ReadonlySet<string> => new Set(text.split(' '));

// Tokens that differ between two ways to write the same code.
const DROPPED = words(
  '; , ( ) { } : -> => const let var await async return function def pass as string number boolean unknown void any never str int bool',
);
const KEYWORDS = words(
  'if else elif for while do switch case default break continue try catch except finally raise throw new typeof instanceof in of is not and or lambda with yield from import global nonlocal del assert this self null undefined None true false True False',
);
const SAME = new Map([
  ['===', '=='],
  ['!==', '!='],
  ['and', '&&'],
  ['or', '||'],
  ['not', '!'],
]);

/** Hashes text to a 24-bit number (FNV-1a), which keeps the index small. */
export function hashOf(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  }
  return hash >>> 8;
}

interface Read {
  /** The token as the shape has it. */
  readonly shape: string;
  /** What the token uses from outside the function, or undefined for a local name, a keyword or an operator. */
  readonly use?: string;
}

function readWord(text: string, locals: ReadonlySet<string>): Read {
  if (locals.has(text)) return { shape: '$' };
  const shape = SAME.get(text) ?? text;
  return KEYWORDS.has(text) ? { shape } : { shape, use: text };
}

function readToken(token: Token, previous: Token | undefined, locals: ReadonlySet<string>): Read | undefined {
  const { kind, text } = token;
  if (kind === 'string') return text === '' ? { shape: '"' } : { shape: '"', use: `"${text}` };
  const isProperty = isOneOf(previous, MEMBER);
  if (kind === 'number' || (isProperty && kind === 'word')) return { shape: text, use: text };
  if (DROPPED.has(text)) return undefined;
  return kind === 'word' ? readWord(text, locals) : { shape: SAME.get(text) ?? text };
}

/** Reads what is compared of a function, so that new names for its locals and another layout change nothing. */
export function profileOf(code: FunctionCode, language: Language): Profile {
  const locals = localNames(code, language);
  const read = code.body.flatMap((token, index) => readToken(token, code.body[index - 1], locals) ?? []);
  const uses = read.flatMap(({ use }) => use ?? []);
  const hashed = uses.map(hashOf);
  const nameKey = (word: string): number => hashOf(`name ${word}`);
  return {
    nameKeys: nameWords(code.name).map(nameKey),
    shape: read.map(({ shape }, index) => hashOf(`${shape} ${read[index + 1]?.shape ?? ''}`)),
    uses: hashed,
    useKeys: [...new Set(hashed)],
    subjects: new Set(uses.filter((use) => /^\w+$/.test(use)).flatMap((use) => nameWords(use).map(nameKey))),
  };
}
