import type { FunctionCode } from './functions.js';
import { CLOSERS, isOneOf, isOp, type Language, MEMBER, OPENERS, type Token } from './tokens.js';

type Tokens = readonly Token[];

const ops = (texts: string): ReadonlySet<string> => new Set(texts.split(' '));
const JS_NAME_ENDS = ops('= : ; {');
const PY_ASSIGNS = ops('= :=');
const NOT_ASSIGNED = ops('( , .');

function wordsOf(tokens: Tokens): string[] {
  return tokens
    .filter((token, index) => token.kind === 'word' && !isOneOf(tokens[index - 1], MEMBER))
    .map((token) => token.text);
}

// The tokens from `from` to the first one outside brackets that `ends` takes.
function upTo(tokens: Tokens, from: number, ends: (token: Token) => boolean): Tokens {
  let depth = 0;
  for (let index = from; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === undefined || (depth <= 0 && ends(token))) return tokens.slice(from, index);
    if (isOneOf(token, OPENERS)) depth += 1;
    if (isOneOf(token, CLOSERS)) depth -= 1;
  }
  return tokens.slice(from);
}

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

const JS_DECLARES = new Set(['const', 'let', 'var', 'catch']);

function jsLocalsAt(tokens: Tokens, index: number): string[] {
  const token = tokens[index];
  if (isOp(token, '=>')) return wordsOf(arrowParams(tokens, index));
  if (token?.kind !== 'word' || !JS_DECLARES.has(token.text)) return [];
  return isOp(tokens[index + 1], '{')
    ? wordsOf(upTo(tokens, index + 2, (next) => isOp(next, '}')))
    : wordsOf(
        upTo(tokens, index + 1, (next) => isOneOf(next, JS_NAME_ENDS) || /^(?:of|in)$/.test(next.text)),
      );
}

function pyLocalsAt(tokens: Tokens, index: number): string[] {
  const token = tokens[index];
  if (token?.kind !== 'word') return [];
  if (token.text === 'for') return wordsOf(upTo(tokens, index + 1, (next) => next.text === 'in'));
  if (token.text === 'lambda') return wordsOf(upTo(tokens, index + 1, (next) => isOp(next, ':')));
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
