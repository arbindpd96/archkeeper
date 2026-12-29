import { CLOSERS, isOneOf, isOp, type Language, OPENERS, type Token, tokenize } from './tokens.js';

/** A module-level function as the source holds it. */
export interface FunctionCode {
  readonly name: string;
  readonly line: number;
  readonly params: readonly Token[];
  readonly body: readonly Token[];
}

interface Found {
  readonly code: FunctionCode;
  /** The index of the first token after the function. */
  readonly end: number;
}

interface Span {
  readonly start: number;
  readonly end: number;
}

const DECLARES = new Set(['const', 'let', 'var']);
// What a `{` follows when it opens an object type in a return type, not the function's body.
const TYPE_GOES_ON = new Set([':', '|', '&', '=>', '<', ',', '?', 'is', 'keyof', 'extends']);

const isWord = (token: Token | undefined, text: string): boolean =>
  token?.kind === 'word' && token.text === text;

// The index after the bracket that closes the one at `open`, or the end when none does.
function afterBrackets(tokens: readonly Token[], open: number): number {
  let depth = 0;
  for (let index = open; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token?.kind !== 'op') continue;
    if (OPENERS.has(token.text)) depth += 1;
    if (CLOSERS.has(token.text)) depth -= 1;
    if (depth === 0) return index + 1;
  }
  return tokens.length;
}

// The index after this token, or after the whole bracketed group it opens.
function step(tokens: readonly Token[], index: number): number {
  const token = tokens[index];
  return isOneOf(token, OPENERS) ? afterBrackets(tokens, index) : index + 1;
}

// The first index from `from` outside brackets that `wanted` takes, or undefined once `stop` takes one first.
function seek(
  tokens: readonly Token[],
  from: number,
  wanted: (token: Token, index: number) => boolean,
  stop: (token: Token) => boolean,
): number | undefined {
  for (let index = from; index < tokens.length; index = step(tokens, index)) {
    const token = tokens[index];
    if (token === undefined) return undefined;
    if (wanted(token, index)) return index;
    if (stop(token)) return undefined;
  }
  return undefined;
}

const endsStatement = (token: Token): boolean =>
  isOp(token, ';') || (token.first && !isOneOf(token, CLOSERS));

function blockAt(tokens: readonly Token[], open: number): Span {
  return { start: open + 1, end: afterBrackets(tokens, open) - 1 };
}

// The `{ ... }` of a function whose parameters end before `from`, past a return type.
function functionBlock(tokens: readonly Token[], from: number): Span | undefined {
  const open = seek(
    tokens,
    from,
    (token, index) => isOp(token, '{') && !TYPE_GOES_ON.has(tokens[index - 1]?.text ?? ''),
    endsStatement,
  );
  return open === undefined ? undefined : blockAt(tokens, open);
}

// An arrow function's body from its `=>`: a block, or an expression up to the end of the statement.
function arrowBody(tokens: readonly Token[], arrow: number): Span {
  const start = arrow + 1;
  if (isOp(tokens[start], '{')) return blockAt(tokens, start);
  return { start, end: seek(tokens, start, endsStatement, () => false) ?? tokens.length };
}

function found(
  tokens: readonly Token[],
  name: Token,
  params: Span,
  body: Span | undefined,
): Found | undefined {
  if (body === undefined) return undefined;
  const code = {
    name: name.text,
    line: name.line,
    params: tokens.slice(params.start, params.end),
    body: tokens.slice(body.start, body.end),
  };
  return { code, end: Math.max(body.end, params.end) };
}

// The index after the type parameters that start at `from`, such as `<T extends { id: string }>`, or `from` itself.
function afterTypeParams(tokens: readonly Token[], from: number): number {
  if (!isOp(tokens[from], '<')) return from;
  let depth = 0;
  for (let index = from; index < tokens.length; index += 1) {
    if (isOp(tokens[index], '<')) depth += 1;
    if (isOp(tokens[index], '>')) depth -= 1;
    if (depth === 0) return index + 1;
  }
  return tokens.length;
}

// `function name(...) { ... }`, with `from` past the name, or past the word `function` where it has none.
function functionFrom(tokens: readonly Token[], name: Token, from: number): Found | undefined {
  const open = afterTypeParams(tokens, tokens[from]?.kind === 'word' ? from + 1 : from);
  if (!isOp(tokens[open], '(')) return undefined;
  const close = afterBrackets(tokens, open);
  return found(tokens, name, { start: open + 1, end: close - 1 }, functionBlock(tokens, close));
}

function arrowFrom(tokens: readonly Token[], name: Token, from: number): Found | undefined {
  if (tokens[from]?.kind === 'word' && isOp(tokens[from + 1], '=>')) {
    return found(tokens, name, { start: from, end: from + 1 }, arrowBody(tokens, from + 1));
  }
  const open = afterTypeParams(tokens, from);
  if (!isOp(tokens[open], '(')) return undefined;
  const close = afterBrackets(tokens, open);
  const typed = isOp(tokens[close], ':');
  const arrow = typed ? seek(tokens, close, (token) => isOp(token, '=>'), endsStatement) : close;
  if (arrow === undefined || !isOp(tokens[arrow], '=>')) return undefined;
  return found(tokens, name, { start: open + 1, end: close - 1 }, arrowBody(tokens, arrow));
}

// `const name = (...) => ...` and `const name = function (...) { ... }`, with a type before the `=` or none.
function assignedFrom(tokens: readonly Token[], name: Token, from: number): Found | undefined {
  const equals = seek(tokens, from, (token) => isOp(token, '='), endsStatement);
  if (equals === undefined) return undefined;
  const value = isWord(tokens[equals + 1], 'async') ? equals + 2 : equals + 1;
  return isWord(tokens[value], 'function')
    ? functionFrom(tokens, name, value + 1)
    : arrowFrom(tokens, name, value);
}

function jsFunctionAt(tokens: readonly Token[], index: number): Found | undefined {
  const token = tokens[index];
  if (token?.kind !== 'word') return undefined;
  const nameAt = isOp(tokens[index + 1], '*') ? index + 2 : index + 1;
  const name = tokens[nameAt];
  if (name?.kind !== 'word') return undefined;
  if (token.text === 'function') return functionFrom(tokens, name, nameAt + 1);
  return DECLARES.has(token.text) ? assignedFrom(tokens, name, nameAt + 1) : undefined;
}

function pyFunctionAt(tokens: readonly Token[], index: number): Found | undefined {
  const def = isWord(tokens[index], 'async') ? index + 1 : index;
  const name = tokens[def + 1];
  const starts = tokens[index]?.first === true && isWord(tokens[def], 'def') && isOp(tokens[def + 2], '(');
  if (!starts || name === undefined) return undefined;
  const close = afterBrackets(tokens, def + 2);
  const colon = seek(
    tokens,
    close,
    (token) => isOp(token, ':'),
    (token) => token.first,
  );
  return colon === undefined
    ? undefined
    : found(tokens, name, { start: def + 3, end: close - 1 }, pyBody(tokens, colon + 1));
}

// A Python function's body up to the next statement at column 0, without its docstring.
function pyBody(tokens: readonly Token[], from: number): Span {
  const start = tokens[from]?.kind === 'string' ? from + 1 : from;
  const end = seek(
    tokens,
    start,
    (token) => token.first,
    () => false,
  );
  return { start, end: end ?? tokens.length };
}

const FUNCTION_AT = { js: jsFunctionAt, py: pyFunctionAt };

/** The functions a source file declares at module level, in order; methods and nested functions are left out. */
export function functionsIn(source: string, language: Language): FunctionCode[] {
  const tokens = tokenize(source, language);
  const functions: FunctionCode[] = [];
  let index = 0;
  while (index < tokens.length) {
    const next = FUNCTION_AT[language](tokens, index);
    if (next !== undefined) functions.push(next.code);
    index = next === undefined ? step(tokens, index) : next.end;
  }
  return functions;
}
