import {
  bodyAt,
  CLOSERS,
  endsStatement,
  isFirst,
  isOneOf,
  isOp,
  jsFunctionAt,
  type Language,
  OPENERS,
  opensBody,
  paramsAt,
  seek,
  setOf,
  type Span,
  step,
  type Token,
} from './functions.js';

/** A declaration as the lookup list shows it; `text` is its first line without the body, such as `def add(a, b)`. */
export interface Declaration {
  readonly name: string;
  readonly line: number;
  readonly text: string;
  /** Whether it is a method, which the list leaves out first when it grows too long. */
  readonly member: boolean;
}

/** A source file split into tokens, with the text they came from. */
interface Code {
  readonly source: string;
  readonly tokens: readonly Token[];
}

/** Where a declaration stands: its first token, its name, the token after its first line, and its class. */
interface Place {
  readonly from: number;
  readonly name: number;
  readonly end: number;
  readonly owner?: string;
}

const MAX_TEXT = 160;
const MAX_PER_FILE = 500;

// The word at an index, or '' for a string, an operator and past the end.
function wordAt({ tokens }: Code, index: number): string {
  const token = tokens[index];
  return token?.kind === 'word' ? token.text : '';
}

const OPENS = setOf('( [');
const CLOSES = setOf(') ]');
const HIDDEN_TEXT = '"…"';
const PLAIN_WORD = /^(["'])[\w-]{1,16}\1$/;
// A quote that is a token of its own opens a text that goes on where the tokens cannot tell.
const LONE_QUOTE = setOf(`' " \``);
// Inside a default value, a comma after one of these need not end it.
const HIDES_COMMAS = /^(?:<|lambda)$/;

// Follows a first line and says for each token whether it is part of a default value. What follows the `=` of a type or
// a variable is one too, up to the arguments. Once a comma need not end the value, all that follows counts as part of it.
function defaultValues(): (token: Token) => boolean {
  let depth = 0;
  // How deep the value's `=` stands, or -1 outside a value.
  let from = -1;
  return (token) => {
    depth += Number(isOneOf(token, OPENERS)) - Number(isOneOf(token, CLOSERS));
    const isOver = from === 0 ? isOp(token, '(') : depth < from || (depth === from && isOp(token, ','));
    if (from < 0 || isOver) from = isOp(token, '=') ? depth : -1;
    else if (from > 0 && HIDES_COMMAS.test(token.text)) depth = Infinity;
    return from >= 0;
  };
}

// The tokens of a span on one line: comments and line breaks go, as does a comma before a closing bracket. A text in
// quotes stays only as one short word outside a default value, since it could hold a secret or an order.
function oneLine({ source, tokens }: Code, start: number, end: number): string {
  const isKept = (token: Token, index: number): boolean =>
    !isOp(token, ',') || !isOneOf(tokens[start + index + 1], CLOSERS);
  const kept = tokens.slice(start, end).filter(isKept);
  const isDefault = defaultValues();
  const isText = ({ kind }: Token, raw: string, isInDefault: boolean): boolean =>
    kind === 'string' && (isInDefault || !PLAIN_WORD.test(raw));
  let text = '';
  for (const [index, token] of kept.entries()) {
    const before = kept[index - 1];
    const isTight = before?.end === token.at || isOneOf(before, OPENS) || isOneOf(token, CLOSES);
    text += isTight || index === 0 ? '' : ' ';
    if (isOneOf(token, LONE_QUOTE)) return text + HIDDEN_TEXT;
    const raw = source.slice(token.at, token.end);
    text += isText(token, raw, isDefault(token)) ? HIDDEN_TEXT : raw;
    if (text.length > MAX_TEXT) break;
  }
  return text;
}

const KEPT_BEFORE_METHOD = setOf('static async get set');

function declarationAt(code: Code, { from, name, end, owner }: Place): Declaration {
  const before = code.tokens.slice(from, name).filter(({ text }) => KEPT_BEFORE_METHOD.has(text));
  const text =
    owner === undefined
      ? oneLine(code, from, end)
      : `${before.map((token) => `${token.text} `).join('')}${owner}.${oneLine(code, name, end)}`;
  return {
    name: wordAt(code, name),
    line: code.tokens[name]?.line ?? 1,
    text: text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text,
    member: owner !== undefined,
  };
}

const JS_BEFORE = setOf('export default declare abstract async');
const WITH_BODY = setOf('class interface enum');
const VARIABLES = setOf('const let var');
const TYPE_STARTS = setOf('= <');
// What stands after a keyword that declares nothing by name, such as in `export default class extends A {}`.
const NO_NAMES: ReadonlySet<string> = new Set(['', 'extends', 'implements']);

function endOfStatement({ tokens }: Code, from: number): number {
  return seek(tokens, from, endsStatement);
}

// The `=` after a declared name, or the statement's end where there is none.
function equalsAt(code: Code, name: number): number {
  const found = seek(code.tokens, name + 1, (token) => isOp(token, '='), endsStatement);
  return found === -1 ? endOfStatement(code, name + 1) : found;
}

// A type is shown whole, unless it is an object type, whose fields the list leaves out.
function typeEnd(code: Code, name: number): number {
  const equals = equalsAt(code, name);
  return isOp(code.tokens[equals + 1], '{') ? equals : endOfStatement(code, name + 1);
}

// Before the `{` of a body, or before the `=>` of an arrow function; `body` is the first token of what follows.
function functionEnd({ tokens }: Code, body: number): number {
  return isOp(tokens[body - 2], '=>') ? body - 2 : body - 1;
}

// Where the first line of a declaration ends; undefined for what the list leaves out.
function jsEnd(code: Code, keyword: string, name: number, isExported: boolean): number | undefined {
  if (WITH_BODY.has(keyword)) return bodyAt(code.tokens, name + 1);
  if (keyword === 'type') {
    return isOneOf(code.tokens[name + 1], TYPE_STARTS) ? typeEnd(code, name) : undefined;
  }
  if (keyword === 'function') return endOfStatement(code, name + 1);
  return isExported && VARIABLES.has(keyword) ? equalsAt(code, name) : undefined;
}

// The declaration of a statement at the left margin. A variable counts when it is exported or holds a function.
function jsPlace(code: Code, from: number): Place | undefined {
  let at = from;
  while (JS_BEFORE.has(wordAt(code, at))) at += 1;
  if (wordAt(code, at) === 'const' && wordAt(code, at + 1) === 'enum') at += 1;
  const [name, [, body]] = jsFunctionAt(code.tokens, at);
  if (NO_NAMES.has(wordAt(code, name))) return undefined;
  const isExported = wordAt(code, from) === 'export';
  const end = body ? functionEnd(code, body[0]) : jsEnd(code, wordAt(code, at), name, isExported);
  return end === undefined ? undefined : { from, name, end: Math.max(end, name + 1) };
}

const MEMBER_BEFORE = setOf('public protected private static abstract override async readonly get set');
const MEMBER_GOES_ON = setOf('* #');
const MEMBER_OPENS = setOf('* # @ [');
const AFTER_MEMBER = setOf('; }');
// What a field's type or value may end with on the line before, when no semicolon follows it.
const BEFORE_MEMBER = setOf(') ] >');

// Whether a class member can start here: on a line of its own that goes on no expression.
function startsMember(tokens: readonly Token[], index: number): boolean {
  const [before, token] = [tokens[index - 1], tokens[index]];
  if (before === undefined || token === undefined || isOp(before, ';')) return true;
  if (token.kind === 'op' && !isOneOf(token, MEMBER_OPENS)) return false;
  if (isOp(before, '}')) return true;
  return token.line > before.line && (before.kind !== 'op' || isOneOf(before, BEFORE_MEMBER));
}

// The index of a method's name, past the words before it; undefined for a private one.
function memberName(code: Code, from: number): number | undefined {
  const isNext = (index: number): boolean =>
    wordAt(code, index) !== '' || isOneOf(code.tokens[index], MEMBER_GOES_ON);
  let at = from;
  while (MEMBER_BEFORE.has(wordAt(code, at)) && isNext(at + 1)) {
    if (wordAt(code, at) === 'private') return undefined;
    at += 1;
  }
  return isOp(code.tokens[at], '*') ? at + 1 : at;
}

// Before a method's body, or before what follows one that has none.
function memberEnd(tokens: readonly Token[], from: number): number {
  const isEnd = (token: Token, index: number): boolean =>
    opensBody(tokens, index) || isOneOf(token, AFTER_MEMBER) || startsMember(tokens, index);
  return seek(tokens, from, isEnd);
}

function jsMember(code: Code, from: number): Place | undefined {
  const { tokens } = code;
  const name = memberName(code, from);
  if (name === undefined || wordAt(code, name) === '') return undefined;
  const params = paramsAt(tokens, isOp(tokens[name + 1], '?') ? name + 2 : name + 1);
  if (params === undefined) return undefined;
  return { from, name, end: memberEnd(tokens, params[1] + 1) };
}

const isColon = (token: Token): boolean => isOp(token, ':');

// `def name(...)`, with any `async` before it, or `class Name(...)`, up to the colon that opens the body.
function pyPlace(code: Code, from: number, words: ReadonlySet<string>): Place | undefined {
  const at = wordAt(code, from) === 'async' ? from + 1 : from;
  if (!words.has(wordAt(code, at)) || wordAt(code, at + 1) === '') return undefined;
  const end = seek(code.tokens, at + 2, isColon, isFirst);
  return end === -1 ? undefined : { from, name: at + 1, end };
}

const DEF = setOf('def');
const DEF_OR_CLASS = setOf('def class');
// A name with two underscores in front is private, or one of Python's own, of which only `__init__` says something.
const HIDDEN = /^__(?!init__$)/;

function pyMember(code: Code, from: number): Place | undefined {
  const place = pyPlace(code, from, DEF);
  return place && !HIDDEN.test(wordAt(code, place.name)) ? place : undefined;
}

// How far from the left margin a token stands.
function columnOf({ source, tokens }: Code, index: number): number {
  const at = tokens[index]?.at ?? 0;
  return at - source.lastIndexOf('\n', at);
}

/** How one language declares things: at the left margin, inside a class, and where a class ends. */
interface Reader {
  readonly top: (code: Code, index: number) => Place | undefined;
  readonly member: (code: Code, index: number) => Place | undefined;
  readonly startsMember: (code: Code, index: number, start: number) => boolean;
  readonly classEnd: (code: Code, opener: number) => number;
}

const READERS: Record<Language, Reader> = {
  js: {
    top: jsPlace,
    member: jsMember,
    startsMember: (code, index, start) => index === start || startsMember(code.tokens, index),
    classEnd: (code, opener) => step(code.tokens, opener) - 1,
  },
  py: {
    top: (code, index) => pyPlace(code, index, DEF_OR_CLASS),
    member: pyMember,
    startsMember: (code, index, start) => columnOf(code, index) === columnOf(code, start),
    classEnd: (code, opener) => seek(code.tokens, opener + 1, isFirst),
  },
};

function membersOf(code: Code, reader: Reader, [start, end]: Span, owner: string): Place[] {
  const places: Place[] = [];
  for (let index = start; index < end;) {
    const place = reader.startsMember(code, index, start) ? reader.member(code, index) : undefined;
    if (place) places.push({ ...place, owner });
    index = place?.end ?? step(code.tokens, index);
  }
  return places;
}

/**
 * The functions, classes, types and exported variables at a file's left margin, and the methods of its classes.
 * What is private to a class or nested in a function is left out, since no other file can use it.
 */
export function declarationsIn(source: string, tokens: readonly Token[], language: Language): Declaration[] {
  const code = { source, tokens };
  const reader = READERS[language];
  const places: Place[] = [];
  for (let index = 0; index < tokens.length && places.length < MAX_PER_FILE;) {
    const place = tokens[index]?.first === true ? reader.top(code, index) : undefined;
    if (place) places.push(place);
    if (place && wordAt(code, place.name - 1) === 'class') {
      const end = reader.classEnd(code, place.end);
      places.push(...membersOf(code, reader, [place.end + 1, end], wordAt(code, place.name)));
      index = end;
    } else index = place?.end ?? step(tokens, index);
  }
  return places.slice(0, MAX_PER_FILE).map((place) => declarationAt(code, place));
}
