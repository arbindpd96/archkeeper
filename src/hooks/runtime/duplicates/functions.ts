/** The languages the duplicate checker reads: JavaScript, TypeScript included, and Python. */
export type Language = 'js' | 'py';

/** One piece of source code; `text` of a string is what stands between its quotes. */
export interface Token {
  readonly kind: string;
  readonly text: string;
  readonly line: number;
  /** Where it starts in the source, and the place after its last character. */
  readonly at: number;
  readonly end: number;
  /** Whether it starts at column 0, where a module's own statements start. */
  readonly first: boolean;
}

/** The words or operators of a space-separated list. */
export const setOf = (list: string): ReadonlySet<string> => new Set(list.split(' '));

/** The operators before a property. */
export const MEMBER = setOf('. ?.');
/** The brackets that open a group. */
export const OPENERS = setOf('( [ {');
/** The brackets that close a group. */
export const CLOSERS = setOf(') ] }');

/** Whether a token is this operator or bracket, never a string that holds its text. */
export function isOp(token: Token | undefined, text: string): boolean {
  return token?.kind === 'op' && token.text === text;
}

/** Whether a token is one of these operators or brackets. */
export function isOneOf(token: Token | undefined, texts: ReadonlySet<string>): boolean {
  return token?.kind === 'op' && texts.has(token.text);
}

// The kind of token each group of a pattern reads, the first group being whitespace and comments.
const KINDS = ' skip string word number op'.split(' ');
// A string ends on its line: were one read on past a backslash there, each quote of an unclosed one would scan the file.
const QUOTED = String.raw`'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"`;
const REST = String.raw`([\p{L}_$][\p{L}\p{N}_$]*)|(\d[\w.]*|\.\d\w*)|(=>|->|:=|\?\.|\?\?|&&|\|\||[=!]==?|<=|>=|\*\*|\/\/|\+\+|--|[-+*/%&|^]=|\S)`;
// An unclosed comment or triple-quoted string runs to the end, so no text makes the scan start over at each opener.
const PATTERNS = {
  js: String.raw`(\s+|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|(${QUOTED})|${REST}`,
  py: String.raw`(\s+|#[^\n]*|\\\n)|([rbfuRBFU]{0,2}(?:"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|${QUOTED}))|${REST}`,
};
const REGEX = /()(\/(?![/*])(?:[^/\\\n[]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/[a-z]*)/y;
// From a backtick, or the brace that ends a `${}`, to the closing backtick or the next `${`.
const TEMPLATE = /()([`}](?:[^`\\$]|\\[\s\S]|\$(?!\{))*(?:`|\$\{)?)/y;
const QUOTES = /^[rbfu]{0,2}(?:"""|'''|['"`}])|(?:"""|'''|['"`]|\$\{)$/gi;
const BEFORE_REGEX = setOf('return typeof case in of delete void throw new else');

// Whether a `/` after this token starts a regular expression rather than a division.
function startsRegex(previous: Token | undefined): boolean {
  if (previous?.kind === 'word') return BEFORE_REGEX.has(previous.text);
  return previous === undefined || (previous.kind === 'op' && !CLOSERS.has(previous.text));
}

function matchAt(pattern: RegExp, source: string, at: number): RegExpExecArray | null {
  pattern.lastIndex = at;
  return pattern.exec(source);
}

// The kind whose group matched; a character no pattern reads is skipped.
function kindOf(match: RegExpExecArray | null): string {
  return KINDS[match?.findIndex((group, index) => index > 0 && group) ?? 1] ?? '';
}

/**
 * Splits source code into tokens without comments, in linear time while its lines are short.
 * Code it cannot read gives odd tokens, never an error.
 */
export function tokenize(source: string, language: Language): Token[] {
  const common = new RegExp(PATTERNS[language], 'uy');
  const tokens: Token[] = [];
  // How many braces were open where each unfinished template began its `${`, innermost last.
  const templates: number[] = [];
  let depth = 0;
  let line = 1;
  // Templates and regular expressions, which no single pattern reads.
  const readJsOnly = (at: number): RegExpExecArray | null => {
    const character = source[at];
    if (character === '/') return startsRegex(tokens.at(-1)) ? matchAt(REGEX, source, at) : null;
    const goesOn = character === '}' && templates.at(-1) === depth;
    if (goesOn) templates.pop();
    if (!goesOn && character !== '`') return null;
    const match = matchAt(TEMPLATE, source, at);
    if (match?.[0].endsWith('${') === true) templates.push(depth);
    return match;
  };
  for (let at = 0; at < source.length;) {
    const match = (language === 'js' ? readJsOnly(at) : null) ?? matchAt(common, source, at);
    const text = match?.[0] ?? ' ';
    const kind = kindOf(match);
    const first = at === 0 || source[at - 1] === '\n';
    if (kind !== 'skip') {
      const bare = kind === 'string' ? text.replace(QUOTES, '') : text;
      tokens.push({ kind, text: bare, line, at, end: at + text.length, first });
    }
    if (kind === 'op') depth += Number(text === '{') - Number(text === '}');
    line += text.split('\n').length - 1;
    at += text.length;
  }
  return tokens;
}

/** A module-level function as the source holds it. */
export interface FunctionCode {
  readonly name: string;
  readonly line: number;
  readonly params: readonly Token[];
  readonly body: readonly Token[];
}

type Tokens = readonly Token[];
/** The index of a span's first token, and the one after its last. */
export type Span = readonly [start: number, end: number];

// What a `{` follows when it opens an object type in a return type, not the function's body.
const TYPE_GOES_ON = setOf(': | & => < , ? is keyof extends');
// What follows an arrow function's parameters; anything else is a value in brackets.
const ARROW_STARTS = setOf(': =>');

const isWord = (token: Token | undefined, text: string): boolean =>
  token?.kind === 'word' && token.text === text;
/** Whether a token starts at column 0. */
export const isFirst = (token: Token): boolean => token.first;
const GOES_ON = setOf(') ] } >');
/** Whether a statement ends before or with this token. */
export const endsStatement = (token: Token): boolean =>
  isOp(token, ';') || (token.first && !isOneOf(token, GOES_ON));

/** The index after the group that the token at `from` opens, or after that token alone when it opens none. */
export function step(tokens: Tokens, from: number, openers = OPENERS, closers = CLOSERS): number {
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

/** The parameters of a function whose type parameters or parameters start at `from`. */
export function paramsAt(tokens: Tokens, from: number): Span | undefined {
  if (tokens[from]?.kind === 'word' && isOp(tokens[from + 1], '=>')) return [from, from + 1];
  const open = isOp(tokens[from], '<') ? step(tokens, from, setOf('<'), setOf('>')) : from;
  return isOp(tokens[open], '(') ? [open + 1, step(tokens, open) - 1] : undefined;
}

/** Whether the token at an index is a `{` that opens a body, not an object type. */
export function opensBody(tokens: Tokens, index: number): boolean {
  return isOp(tokens[index], '{') && !TYPE_GOES_ON.has(tokens[index - 1]?.text ?? '');
}

/** The index of the `{` that opens a body, from `from` on; -1 when the statement ends first. */
export function bodyAt(tokens: Tokens, from: number): number {
  return seek(tokens, from, (_token, index) => opensBody(tokens, index), endsStatement);
}

// The body of a function whose parameters end at `end`: a block after a return type or none, or what an arrow gives.
function jsBody(tokens: Tokens, end: number, isArrow: boolean): Span | undefined {
  const from = isOp(tokens[end], ')') ? end + 1 : end;
  if (isArrow && !isOneOf(tokens[from], ARROW_STARTS)) return undefined;
  const isArrowSign = (token: Token): boolean => isOp(token, '=>');
  const found = isArrow ? seek(tokens, from, isArrowSign, endsStatement) : bodyAt(tokens, from);
  const start = isArrow ? found + 1 : found;
  if (found === -1 || start >= tokens.length) return undefined;
  return isOp(tokens[start], '{')
    ? [start + 1, step(tokens, start) - 1]
    : [start, seek(tokens, start, endsStatement)];
}

/** The index of a declaration's name, then where its parameters and body are, both only when it is a function. */
type Found = readonly [name: number, spans: readonly [params?: Span, body?: Span | undefined]];

const DECLARES = setOf('const let var');

// The index of the value a declaration gives its name, after any `async`; 0 or 1 when it gives none.
function valueAt(tokens: Tokens, from: number): number {
  const value = seek(tokens, from, (token) => isOp(token, '='), endsStatement) + 1;
  return isWord(tokens[value], 'async') ? value + 1 : value;
}

/** Reads `function name() {}`, `const name = function () {}` and `const name = () => ...`. */
export function jsFunctionAt(tokens: Tokens, index: number): Found {
  const name = isOp(tokens[index + 1], '*') ? index + 2 : index + 1;
  const value = DECLARES.has(tokens[index]?.text ?? '') ? valueAt(tokens, name + 1) : index;
  const isArrow = !isWord(tokens[value], 'function');
  if (value < index || (isArrow && value === index)) return [name, []];
  const open = isArrow ? value : seek(tokens, value, (token) => isOp(token, '(') || isOp(token, '<'));
  const params = paramsAt(tokens, open);
  return [name, params ? [params, jsBody(tokens, params[1], isArrow)] : []];
}

// `def name(): ...`, its body running to the next statement at column 0, without its docstring.
function pyFunctionAt(tokens: Tokens, index: number): Found {
  const def = isWord(tokens[index], 'async') ? index + 1 : index;
  if (tokens[index]?.first !== true || !isWord(tokens[def], 'def')) return [def, []];
  const params = paramsAt(tokens, def + 2);
  if (params === undefined) return [def, []];
  const colon = seek(tokens, params[1] + 1, (token) => isOp(token, ':'), isFirst);
  const start = tokens[colon + 1]?.kind === 'string' ? colon + 2 : colon + 1;
  return [def + 1, [params, colon === -1 ? undefined : [start, seek(tokens, start, isFirst)]]];
}

const DECLARATIONS = setOf('const let var function def');
// Reading a declaration may scan to the end of the file, so a file made of thousands of them is read only this far.
const MAX_DECLARATIONS = 500;

/** The functions a source file declares at module level, in order; methods and nested functions are left out. */
export function functionsIn(source: string, language: Language): FunctionCode[] {
  return functionsOf(tokenize(source, language), language);
}

/** The same functions, for a caller that has split the source into tokens already. */
export function functionsOf(tokens: Tokens, language: Language): FunctionCode[] {
  const functions: FunctionCode[] = [];
  let index = 0;
  let declarations = 0;
  while (index < tokens.length && declarations < MAX_DECLARATIONS) {
    declarations += Number(DECLARATIONS.has(tokens[index]?.text ?? ''));
    const [at, [params, body]] = (language === 'js' ? jsFunctionAt : pyFunctionAt)(tokens, index);
    const name = tokens[at];
    if (name?.kind === 'word' && params !== undefined && body !== undefined) {
      const { text, line } = name;
      functions.push({ name: text, line, params: tokens.slice(...params), body: tokens.slice(...body) });
      index = body[1];
    } else index = step(tokens, index);
  }
  return functions;
}
