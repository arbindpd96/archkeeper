import { type FunctionCode, seek } from './functions.js';
import { isOneOf, isOp, type Language, MEMBER, setOf, type Token } from './tokens.js';

type Tokens = readonly Token[];

const JS_NAME_ENDS = setOf('= : ; {');
const PY_ASSIGNS = setOf('= :=');
const NOT_ASSIGNED = setOf('( , .');

function wordsOf(tokens: Tokens): string[] {
  return tokens
    .filter((token, index) => token.kind === 'word' && !isOneOf(tokens[index - 1], MEMBER))
    .map((token) => token.text);
}

// The words from `from` to the first token outside brackets that `ends` takes.
const wordsTo = (tokens: Tokens, from: number, ends: (token: Token) => boolean): string[] =>
  wordsOf(tokens.slice(from, seek(tokens, from, ends)));

// The parameters of the arrow function whose `=>` is at `arrow`.
function arrowParams(tokens: Tokens, arrow: number): Tokens {
  let depth = 0;
  for (let index = arrow - 1; index >= 0; index -= 1) {
    if (isOp(tokens[index], ')')) depth += 1;
    if (isOp(tokens[index], '(')) depth -= 1;
    if (depth === 0) return tokens.slice(index, arrow);
  }
  return [];
}

const JS_DECLARES = setOf('const let var catch');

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

/** The names a function gives its own parameters and variables, which another author would choose differently. */
export function localNames({ params, body }: FunctionCode, language: Language): ReadonlySet<string> {
  const localsAt = language === 'js' ? jsLocalsAt : pyLocalsAt;
  return new Set([...wordsOf(params), ...body.flatMap((_token, index) => localsAt(body, index))]);
}
