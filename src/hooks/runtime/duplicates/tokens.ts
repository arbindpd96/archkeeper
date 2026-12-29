/** The languages the duplicate checker reads: JavaScript, TypeScript included, and Python. */
export type Language = 'js' | 'py';

/** One piece of source code; `text` of a string is what stands between its quotes. */
export interface Token {
  readonly kind: string;
  readonly text: string;
  readonly line: number;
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
const QUOTED = String.raw`'(?:[^'\\\n]|\\[\s\S])*'|"(?:[^"\\\n]|\\[\s\S])*"`;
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

/** Splits source code into tokens without comments, in linear time; code it cannot read gives odd tokens, no error. */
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
      tokens.push({ kind, text: kind === 'string' ? text.replace(QUOTES, '') : text, line, first });
    }
    if (kind === 'op') depth += Number(text === '{') - Number(text === '}');
    line += text.split('\n').length - 1;
    at += text.length;
  }
  return tokens;
}
