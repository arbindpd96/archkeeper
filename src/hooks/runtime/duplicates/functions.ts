import { CLOSERS, isOneOf, isOp, type Language, OPENERS, setOf, type Token, tokenize } from './tokens.js';

/** A module-level function as the source holds it. */
export interface FunctionCode {
  readonly name: string;
  readonly line: number;
  readonly params: readonly Token[];
  readonly body: readonly Token[];
}

type Tokens = readonly Token[];
/** The index of a span's first token, and the one after its last. */
type Span = readonly [start: number, end: number];

// What a `{` follows when it opens an object type in a return type, not the function's body.
const TYPE_GOES_ON = setOf(': | & => < , ? is keyof extends');
// What follows an arrow function's parameters; anything else is a value in brackets.
const ARROW_STARTS = setOf(': =>');

const isWord = (token: Token | undefined, text: string): boolean =>
  token?.kind === 'word' && token.text === text;
const isFirst = (token: Token): boolean => token.first;
const endsStatement = (token: Token): boolean =>
  isOp(token, ';') || (token.first && !isOneOf(token, CLOSERS));

// The index after the group that the token at `from` opens, or after that token alone when it opens none.
function step(tokens: Tokens, from: number, openers = OPENERS, closers = CLOSERS): number {
  let depth = 0;
  for (let index = from; index < tokens.length; index += 1) {
    if (isOneOf(tokens[index], openers)) depth += 1;
    else if (index > from && isOneOf(tokens[index], closers)) depth -= 1;
    if (depth === 0) return index + 1;
  }
  return tokens.length;
}

/** The first index from `from` outside brackets that `wanted` takes, or the end; -1 once `stop` takes one first. */
export function seek(
  tokens: Tokens,
  from: number,
  wanted: (token: Token, index: number) => boolean,
  stop: (token: Token) => boolean = () => false,
): number {
  for (let index = from; index < tokens.length; index = step(tokens, index)) {
    const token = tokens[index];
    if (token === undefined || wanted(token, index)) return index;
    if (stop(token)) return -1;
  }
  return tokens.length;
}

const LESS = setOf('<');
const GREATER = setOf('>');

// The parameters of a function whose type parameters or parameters start at `from`.
function paramsAt(tokens: Tokens, from: number): Span | undefined {
  if (tokens[from]?.kind === 'word' && isOp(tokens[from + 1], '=>')) return [from, from + 1];
  const open = isOp(tokens[from], '<') ? step(tokens, from, LESS, GREATER) : from;
  return isOp(tokens[open], '(') ? [open + 1, step(tokens, open) - 1] : undefined;
}

// The body of a function whose parameters end at `end`: a block after a return type or none, or what an arrow gives.
function jsBody(tokens: Tokens, end: number, isArrow: boolean): Span | undefined {
  const from = isOp(tokens[end], ')') ? end + 1 : end;
  if (isArrow && !isOneOf(tokens[from], ARROW_STARTS)) return undefined;
  const opensBody = (token: Token, index: number): boolean =>
    isArrow ? isOp(token, '=>') : isOp(token, '{') && !TYPE_GOES_ON.has(tokens[index - 1]?.text ?? '');
  const found = seek(tokens, from, opensBody, endsStatement);
  const start = isArrow ? found + 1 : found;
  if (found === -1 || start >= tokens.length) return undefined;
  return isOp(tokens[start], '{')
    ? [start + 1, step(tokens, start) - 1]
    : [start, seek(tokens, start, endsStatement)];
}

type Found = readonly [name: number, params?: Span | undefined, body?: Span | undefined];

const DECLARES = setOf('const let var');
const startsParams = (token: Token): boolean => isOp(token, '(') || isOp(token, '<');

// The index of the value a declaration gives its name, after any `async`; 0 or 1 when it gives none.
function valueAt(tokens: Tokens, from: number): number {
  const value = seek(tokens, from, (token) => isOp(token, '='), endsStatement) + 1;
  return isWord(tokens[value], 'async') ? value + 1 : value;
}

// `function name() {}`, `const name = function () {}` and `const name = () => ...`.
function jsFunctionAt(tokens: Tokens, index: number): Found {
  const name = isOp(tokens[index + 1], '*') ? index + 2 : index + 1;
  const value = DECLARES.has(tokens[index]?.text ?? '') ? valueAt(tokens, name + 1) : index;
  const isArrow = !isWord(tokens[value], 'function');
  if (value < index || (isArrow && value === index)) return [name];
  const params = paramsAt(tokens, isArrow ? value : seek(tokens, value, startsParams));
  return [name, params, params && jsBody(tokens, params[1], isArrow)];
}

// `def name(): ...`, its body running to the next statement at column 0, without its docstring.
function pyFunctionAt(tokens: Tokens, index: number): Found {
  const def = isWord(tokens[index], 'async') ? index + 1 : index;
  const params = paramsAt(tokens, def + 2);
  if (tokens[index]?.first !== true || !isWord(tokens[def], 'def') || params === undefined) return [def];
  const colon = seek(tokens, params[1] + 1, (token) => isOp(token, ':'), isFirst);
  const start = tokens[colon + 1]?.kind === 'string' ? colon + 2 : colon + 1;
  return [def + 1, params, colon === -1 ? undefined : [start, seek(tokens, start, isFirst)]];
}

/** The functions a source file declares at module level, in order; methods and nested functions are left out. */
export function functionsIn(source: string, language: Language): FunctionCode[] {
  const tokens = tokenize(source, language);
  const functions: FunctionCode[] = [];
  let index = 0;
  while (index < tokens.length) {
    const [at, params, body] = (language === 'js' ? jsFunctionAt : pyFunctionAt)(tokens, index);
    const name = tokens[at];
    if (name?.kind === 'word' && params !== undefined && body !== undefined) {
      const { text, line } = name;
      functions.push({ name: text, line, params: tokens.slice(...params), body: tokens.slice(...body) });
      index = body[1];
    } else index = step(tokens, index);
  }
  return functions;
}
