import { Lexer, type Token, type Tokens, type TokensList, Tokenizer } from 'marked';
import { toLf } from './text.js';

/**
 * The most lexing work, in estimated nanoseconds, for one file: marked can take seconds on a hostile text.
 * The estimate bounds only the costs that `RATE` models.
 */
const MAX_LEX_NANOSECONDS = 100_000_000;
/** marked recurses once per nested list, quote, emphasis or link; past this depth the kit counts nothing. */
const MAX_DEPTH = 64;
/** The cost of one call that lexes blocks or inline text, and of each character it reads. */
const CALL = { block: 2000, inline: 1000, perChar: 200 } as const;
/** The costs that grow faster than the text, each per unit of what it multiplies. */
const RATE = {
  /** Each line of a list item rescans the rest of its run of lines. */
  itemLine: 5,
  /** After a rule or one-line HTML, the next paragraph rescans the run. */
  paragraphBreak: 3,
  /** Each lazy line of a quote copies the lines the quote has left. */
  quoteBreak: 0.5,
  /** A last line that opens with `~~~` backtracks over itself. */
  tildeTail: 0.5,
  /** An emphasis opener scans the delimiter runs after it. */
  emphasisRun: 60,
  /** A delimiter or a code span opener scans the rest of the inline text. */
  scan: 3,
  /** So does a tag. */
  tag: 0.5,
  /** A masked span copies the inline text. */
  mask: 0.3,
  /** A nested quote is read again at each level. */
  quoteChar: 20,
} as const;

const BLANK = /^[ \t]*$/;
const QUOTE = /^ {0,3}>/;
const TILDE_FENCE = /^ {0,3}~~~/;
// A list opener indented by 1 to 3 spaces counts too. When marked looks for a heading's underline, it stops only at a
// bullet in column 0, so each such paragraph rescans the run.
const PARAGRAPH_BREAK =
  /^(?: {0,3}(?:(?:(?:-[\t ]*){3,}|(?:_[ \t]*){3,}|(?:\*[ \t]*){3,})$|<(?:!--|script|pre|style|textarea))| {1,3}(?:[*+-]|1[.)]) )/i;

/**
 * Why a text has no tokens: it passes the kit's limit of `work` or `depth`, or `marked` itself fails on it.
 * Claude Code may still read a file past the kit's limits, and may skip one that marked fails on.
 */
export type LexRefusal = 'work' | 'depth' | 'marked';

/** A lexed text: the text itself with LF line ends, its tokens, and where in it each top-level token starts. */
export interface LexedText {
  readonly source: string;
  readonly tokens: TokensList;
  readonly starts: readonly number[];
}

/** Thrown inside the lexer when a text goes past one of the kit's own limits. */
class LimitReached extends Error {
  readonly limit: 'work' | 'depth';

  constructor(limit: 'work' | 'depth') {
    super(`the text goes past the kit's ${limit} limit`);
    this.limit = limit;
  }
}

/** What the runs of non-blank lines make marked rescan: each run's length times its lines, and times its breaks. */
interface Rescans {
  readonly lines: number;
  readonly breaks: number;
}

function rescannedRuns(lines: readonly string[]): Rescans {
  const total = { lines: 0, breaks: 0 };
  const run = { lines: 0, breaks: 0, length: 0 };
  for (const line of [...lines, '']) {
    if (BLANK.test(line)) {
      total.lines += run.lines * run.length;
      total.breaks += run.breaks * run.length;
      Object.assign(run, { lines: 0, breaks: 0, length: 0 });
    } else {
      run.lines += 1;
      run.breaks += PARAGRAPH_BREAK.test(line) ? 1 : 0;
      run.length += line.length + 1;
    }
  }
  return total;
}

/** What lexing the blocks of `src` costs beyond its length; a top-level paragraph takes its whole run at once. */
function blockWork(src: string, top: boolean): number {
  const lines = src.split('\n');
  const rescans = rescannedRuns(lines);
  const quoteBreaks = lines.filter(
    (line, index) => index > 0 && QUOTE.test(lines[index - 1] ?? '') && !QUOTE.test(line),
  );
  const last = lines.at(-1) ?? '';
  const tail = TILDE_FENCE.test(last) ? last.length ** 2 : 0;
  return (
    (top ? RATE.paragraphBreak * rescans.breaks : RATE.itemLine * rescans.lines) +
    RATE.quoteBreak * quoteBreaks.length * lines.length +
    RATE.tildeTail * tail
  );
}

function matches(src: string, pattern: RegExp): string[] {
  return src.match(pattern) ?? [];
}

/** What lexing the inline text of `src` costs beyond its length. */
function inlineWork(src: string): number {
  const runs = matches(src, /\*+|_+/g);
  const delimiters = runs.reduce((sum, run) => sum + run.length, 0);
  const tickLengths = new Set(matches(src, /`+/g).map((run) => run.length)).size;
  const tags = matches(src, /</g).length;
  const masked = matches(src, /[`<[\\]/g).length;
  return (
    RATE.emphasisRun * runs.length ** 2 +
    src.length * (RATE.scan * (delimiters + tickLengths) + RATE.tag * tags + RATE.mask * masked)
  );
}

/** The work and nesting depth one lexing has used, refused past the kit's limits. */
class WorkBudget {
  #work = 0;
  #depth = 0;

  spend(work: number): void {
    this.#work += work;
    if (this.#work > MAX_LEX_NANOSECONDS) throw new LimitReached('work');
  }

  /** Whether the blocks being lexed are the text's own, not those of a quote or a list in it. */
  get atTop(): boolean {
    return this.#depth === 1;
  }

  nested<T>(lex: () => T): T {
    if (this.#depth >= MAX_DEPTH) throw new LimitReached('depth');
    this.#depth += 1;
    try {
      return lex();
    } finally {
      this.#depth -= 1;
    }
  }
}

/** A Tokenizer that counts the work of each quote and notes where each top-level token starts. */
class BoundedTokenizer extends Tokenizer {
  readonly #budget: WorkBudget;
  readonly #length: number;
  readonly starts: number[] = [];

  constructor(budget: WorkBudget, length: number) {
    super();
    this.#budget = budget;
    this.#length = length;
  }

  // marked tries this rule first at every block, on the text left to lex. A block that adds no token, such as a link
  // reference definition, leaves its place to the next one.
  override space(src: string): Tokens.Space | undefined {
    if (this.#budget.atTop) this.starts[this.lexer.tokens.length] = this.#length - src.length;
    return super.space(src);
  }

  // marked reads a quote that ends in a quote again at each level, without a call of `blockTokens` in between.
  override blockquote(src: string): Tokens.Blockquote | undefined {
    const quote = QUOTE.test(src) ? this.rules.block.blockquote.exec(src) : null;
    if (quote !== null) this.#budget.spend(RATE.quoteChar * quote[0].length);
    return super.blockquote(src);
  }
}

/**
 * A Lexer that counts its work before each call and stops past the budget or the depth.
 * It lexes inline text without an `@` too, since deep nesting there makes Claude Code skip the file (reference §2.1).
 */
class BoundedLexer extends Lexer {
  readonly #budget: WorkBudget;

  constructor(budget: WorkBudget, tokenizer: BoundedTokenizer) {
    super({ gfm: false, tokenizer });
    this.#budget = budget;
  }

  override blockTokens(src: string, tokens?: Token[], lastParagraphClipped?: boolean): Token[];
  override blockTokens(src: string, tokens?: TokensList, lastParagraphClipped?: boolean): TokensList;
  override blockTokens(src: string, tokens: Token[] = [], lastParagraphClipped = false): Token[] {
    this.#budget.spend(CALL.block + CALL.perChar * src.length);
    this.#budget.spend(blockWork(src, this.state.top));
    return this.#budget.nested(() => super.blockTokens(src, tokens, lastParagraphClipped));
  }

  override inlineTokens(src: string, tokens: Token[] = []): Token[] {
    this.#budget.spend(CALL.inline + CALL.perChar * src.length);
    this.#budget.spend(inlineWork(src));
    return this.#budget.nested(() => super.inlineTokens(src, tokens));
  }
}

/** Lexes a text as Claude Code does (reference §2.1), or says why it did not. */
export function lexedTokens(text: string): LexedText | LexRefusal {
  const source = toLf(text);
  const budget = new WorkBudget();
  const tokenizer = new BoundedTokenizer(budget, source.length);
  try {
    const tokens = new BoundedLexer(budget, tokenizer).lex(source);
    return { source, tokens, starts: tokenizer.starts };
  } catch (error) {
    // marked's errors have no type of their own, and init must not fail on a file it only reads. A bug in the classes
    // above would end here too; the tests of texts that do import would show it.
    return error instanceof LimitReached ? error.limit : 'marked';
  }
}
