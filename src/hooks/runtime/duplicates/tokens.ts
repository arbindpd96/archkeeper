/** The languages the duplicate checker reads: JavaScript, TypeScript included, and Python. */
export type Language = 'js' | 'py';

/** One piece of source code; `text` of a string is what stands between its quotes. */
export interface Token {
  readonly kind: 'word' | 'number' | 'string' | 'op';
  readonly text: string;
  readonly line: number;
  /** Whether it starts at column 0, where a module's own statements start. */
  readonly first: boolean;
}

const NUMBER = String.raw`(?<number>\d[\w.]*|\.\d\w*)`;
const WORD = String.raw`(?<word>[\p{L}_$][\p{L}\p{N}_$]*)`;
const OPERATOR = String.raw`(?<op>=>|->|:=|\?\.|\?\?|&&|\|\||[=!]==?|<=|>=|\*\*|\/\/|\+\+|--|[-+*/%&|^]=|\S)`;
// An unclosed comment or triple-quoted string runs to the end, so no text makes the scan start over at each opener.
const PATTERNS: Readonly<Record<Language, string>> = {
  js: String.raw`(?<skip>\s+|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|'(?<single>(?:[^'\\\n]|\\[\s\S])*)'|"(?<double>(?:[^"\\\n]|\\[\s\S])*)"|${WORD}|${NUMBER}|${OPERATOR}`,
  py: String.raw`(?<skip>\s+|#[^\n]*|\\\n)|[rbfuRBFU]{0,2}(?:(?<quotes>"""|''')(?<triple>[\s\S]*?)(?:\k<quotes>|$)|'(?<single>(?:[^'\\\n]|\\[\s\S])*)'|"(?<double>(?:[^"\\\n]|\\[\s\S])*)")|${WORD}|${NUMBER}|${OPERATOR}`,
};
const REGEX = /\/(?:[^/\\\n[]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/[a-z]*/y;
const TEMPLATE_TEXT = /(?:[^`\\$]|\\[\s\S]|\$(?!\{))*/y;
const BEFORE_REGEX = new Set([
  'return',
  'typeof',
  'case',
  'in',
  'of',
  'delete',
  'void',
  'throw',
  'new',
  'else',
]);
/** The operators before a property. */
export const MEMBER: ReadonlySet<string> = new Set(['.', '?.']);
/** The brackets that open a group. */
export const OPENERS: ReadonlySet<string> = new Set(['(', '[', '{']);
/** The brackets that close a group. */
export const CLOSERS: ReadonlySet<string> = new Set([')', ']', '}']);

/** Whether a token is this operator or bracket, never a string that holds its text. */
export function isOp(token: Token | undefined, text: string): boolean {
  return token?.kind === 'op' && token.text === text;
}

/** Whether a token is one of these operators or brackets. */
export function isOneOf(token: Token | undefined, texts: ReadonlySet<string>): boolean {
  return token?.kind === 'op' && texts.has(token.text);
}

// Whether a `/` after this token starts a regular expression rather than a division.
function startsRegex(previous: Token | undefined): boolean {
  if (previous === undefined) return true;
  if (previous.kind === 'word') return BEFORE_REGEX.has(previous.text);
  return previous.kind === 'op' && !CLOSERS.has(previous.text);
}

class Scanner {
  readonly tokens: Token[] = [];
  private position = 0;
  private line = 1;
  // The brace depth at which each open `${` ends, innermost last.
  private readonly templates: number[] = [];
  private depth = 0;
  private readonly source: string;
  private readonly language: Language;
  private readonly pattern: RegExp;

  constructor(source: string, language: Language) {
    this.source = source;
    this.language = language;
    this.pattern = new RegExp(PATTERNS[language], 'uy');
  }

  run(): Token[] {
    while (this.position < this.source.length) {
      if (this.language === 'py' || !this.readJsOnly()) this.readCommon();
    }
    return this.tokens;
  }

  private push(kind: Token['kind'], text: string, length: number): void {
    const first = this.position === 0 || this.source[this.position - 1] === '\n';
    this.tokens.push({ kind, text, line: this.line, first });
    this.advance(length);
  }

  private advance(length: number): void {
    const end = this.position + length;
    let newline = this.source.indexOf('\n', this.position);
    while (newline !== -1 && newline < end) {
      this.line += 1;
      newline = this.source.indexOf('\n', newline + 1);
    }
    this.position = end;
  }

  private readCommon(): void {
    this.pattern.lastIndex = this.position;
    const match = this.pattern.exec(this.source);
    if (match === null) {
      this.position += 1;
      return;
    }
    const { skip, word, number, op, single, double, triple } = match.groups ?? {};
    const length = match[0].length;
    if (skip !== undefined) this.advance(length);
    else if (word !== undefined) this.push('word', word, length);
    else if (number !== undefined) this.push('number', number, length);
    else if (op !== undefined) this.push('op', op, length);
    else this.push('string', single ?? double ?? triple ?? '', length);
  }

  // Templates and regular expressions, which no single pattern reads; false when neither starts here.
  private readJsOnly(): boolean {
    const character = this.source[this.position];
    if (character === '`') return this.readTemplate();
    if (character === '{') this.depth += 1;
    if (character === '}') {
      if (this.templates.at(-1) === this.depth) {
        this.templates.pop();
        return this.readTemplate();
      }
      this.depth -= 1;
    }
    const next = this.source[this.position + 1];
    if (character !== '/' || next === '/' || next === '*' || !startsRegex(this.tokens.at(-1))) return false;
    REGEX.lastIndex = this.position;
    const match = REGEX.exec(this.source);
    if (match === null) return false;
    this.push('string', match[0], match[0].length);
    return true;
  }

  // From an opening backtick, or the brace that ends a `${}`, to the closing backtick or the next `${`.
  private readTemplate(): boolean {
    TEMPLATE_TEXT.lastIndex = this.position + 1;
    const text = TEMPLATE_TEXT.exec(this.source)?.[0] ?? '';
    const opens = this.source.startsWith('${', this.position + 1 + text.length);
    this.push('string', text, text.length + (opens ? 3 : 2));
    if (opens) this.templates.push(this.depth);
    return true;
  }
}

/** Splits source code into tokens without comments, in linear time; code it cannot read gives odd tokens, no error. */
export function tokenize(source: string, language: Language): Token[] {
  return new Scanner(source, language).run();
}
