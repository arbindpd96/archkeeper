import { Statements } from './statements.js';
import { COMPOUND_ENDS, endsHead, isAssignment, wordSet } from './syntax.js';
import type { RawCommand, Word } from './types.js';
import {
  arithmeticEnd,
  newWord,
  type ParseContext,
  type Pipe,
  type Sequence,
  WordReader,
} from './word-reader.js';

const MAX_NESTING = 32;

const OPERATORS = '&& &>> &> || |& ;; <<< <<- << <> <& >> >| >& & | ; < > ( ) \n'.split(' ');
const REDIRECTS: ReadonlySet<string> = wordSet('&>> &> <<< <<- << <> <& >> >| >& < >');
const OUTPUT_REDIRECTS: ReadonlySet<string> = wordSet('&>> &> <> >> >| >& >');
const RESERVED_WORDS: ReadonlySet<string> = wordSet(
  '! { } if then elif else fi do done while until case esac for select function coproc',
);
const EMPTY_PARENS_END = /[ \t]*\)/y;
// What `((…))` holds when it is only plain arithmetic.
const MATH = /^[\w\s+*/%<>=!&|^?:,()-]*$/;
const ARRAY_INDEX = /^\[[^\]]*\]\+?=/;

/** An empty raw command. */
export function newCommand(): RawCommand {
  return {
    words: [],
    redirects: [],
    outputs: [],
    heredocs: [],
    subs: [],
    pipes: [],
    definesFunction: false,
    caseSubject: false,
    owner: '',
    sure: false,
  };
}

function newSequence(cmd: RawCommand, pipe: Pipe, terminator: string | null): Sequence {
  return { cmd, pipe, skipName: false, functionName: '', closed: false, inTest: false, terminator };
}

interface PendingHeredoc {
  readonly delimiter: string;
  readonly stripTabs: boolean;
  readonly expands: boolean;
  readonly cmd: RawCommand;
  readonly pipe: Pipe;
}

// `2>err` and `3<&0` name a file descriptor, which is no word of the command.
function isDescriptorPrefix(word: Word, next: string): boolean {
  return !word.quoted && /^\d+$/.test(word.text) && (next === '<' || next === '>');
}

function opensArray(word: Word, next: string): boolean {
  return next === '(' && isAssignment(word.text) && word.text.endsWith('=');
}

/**
 * Parses nested constructs, such as `$(...)` and groups, in place from the same cursor, so the source is scanned once.
 * Only backtick bodies and here-documents are scanned again, and their escaping keeps that bounded.
 */
class Parser extends WordReader {
  private readonly pendingHeredocs: PendingHeredoc[] = [];
  private lastWordEnd = -1;
  private mathEnd = 0;
  // The reserved word or `]]` that the words of the current command follow, or ''.
  private head = '';
  private readonly top = new Statements();

  protected child(source: string): Parser {
    return new Parser(source, this.context);
  }

  parseSequence(terminator: string | null): void {
    const cmd = { ...newCommand(), caseSubject: terminator === 'esac' };
    const seq = newSequence(cmd, this.newPipe(), terminator);
    while (this.step(seq));
    if (terminator !== null && !seq.closed) this.fail(`a missing closing "${terminator}"`);
    this.finishCommand(seq);
    if (terminator === null && this.pendingHeredocs.length > 0) this.fail('an unterminated here-document');
  }

  nested(seq: Sequence, subs: RawCommand[] | null, parse: () => void): void {
    const { frames } = this.context;
    if (frames.length >= MAX_NESTING) this.fail('nesting that is too deep');
    frames.push({ pipe: { ...seq.pipe }, subs });
    parse();
    frames.pop();
  }

  private newPipe(): Pipe {
    this.context.pipelines += 1;
    return { pipeline: this.context.pipelines, stage: 0 };
  }

  private step(seq: Sequence): boolean {
    this.skipBlanks();
    const { char } = this;
    if (char === '') return false;
    seq.closed = char === ')' && seq.terminator === ')';
    if (seq.closed) this.pos += 1;
    else if (char === '#') this.pos = this.lineEnd();
    else if (this.atWordEnd()) this.applyOperator(seq, this.operatorAt());
    else this.addWord(seq);
    return !seq.closed;
  }

  private operatorAt(): string {
    return (
      OPERATORS.find((operator) => this.src.startsWith(operator, this.pos)) ??
      this.fail('an unknown operator')
    );
  }

  private skipBlanks(blank = /[ \t]/): void {
    while (blank.test(this.char) || this.src.startsWith('\\\n', this.pos)) {
      this.pos += this.char === '\\' ? 2 : 1;
    }
  }

  private lineEnd(): number {
    const end = this.src.indexOf('\n', this.pos);
    return end === -1 ? this.src.length : end;
  }

  private applyOperator(seq: Sequence, operator: string): void {
    const adjacentToWord = this.lastWordEnd === this.pos;
    this.pos += operator.length;
    if (REDIRECTS.has(operator)) {
      this.redirect(seq, operator);
    } else if (operator === ')' && seq.terminator === 'esac') {
      // The words before `)` in a case statement are patterns, not a command.
      seq.cmd = newCommand();
      seq.inTest = false;
    } else {
      const [name] = seq.cmd.words;
      const defines = operator === '(' && this.namesFunction(seq);
      seq.cmd.definesFunction ||= defines;
      this.finishCommand(seq);
      if (defines) seq.functionName = name?.text ?? '';
      this.afterCommand(seq, operator, adjacentToWord);
    }
  }

  // Called just after a `(`. Besides a function's name, only `time`, `[[` and a case pattern take one in every shell.
  // Any other records an unnamed command.
  private namesFunction({ cmd, pipe }: Sequence): boolean {
    const { words, redirects, caseSubject } = cmd;
    if (words.length === 1 && this.emptyParensFollow()) return true;
    const plain = caseSubject || /^(?:\[\[(?: |$)|time$)/.test(words.map(({ text }) => text).join(' '));
    if (words.length + redirects.length === 0) {
      const end = this.char === '(' ? arithmeticEnd(this.src, this.pos + 1) : undefined;
      if (end !== undefined && MATH.test(this.src.slice(this.pos, end))) this.mathEnd = end;
    } else if (!plain && this.pos >= this.mathEnd) {
      this.recordUnnamed(pipe);
    }
    return false;
  }

  // A command nobody can name asks, and unlike `fail` it leaves the rest of the line to be judged.
  private recordUnnamed(pipe: Pipe): void {
    this.record({ ...newCommand(), words: [{ ...newWord(), text: '(', splits: true }] }, pipe);
  }

  // Called just after a `(`: `name()` and `name ( )` define a function.
  private emptyParensFollow(): boolean {
    EMPTY_PARENS_END.lastIndex = this.pos;
    return EMPTY_PARENS_END.test(this.src);
  }

  private afterCommand(seq: Sequence, operator: string, adjacentToWord: boolean): void {
    const { commands, frames } = this.context;
    if (operator !== '(' && frames.length === 0) this.top.link(operator, commands);
    if (operator === '(') this.group(seq, adjacentToWord);
    else if (operator === '|' || operator === '|&') seq.pipe.stage += 1;
    else seq.pipe = this.newPipe();
    if (operator === '\n') this.readHeredocBodies();
  }

  private group(seq: Sequence, adjacentToWord: boolean): void {
    // zsh glob qualifiers such as *(e:'cmd':) run code that bash would reject, so refuse to guess.
    const empty = this.emptyParensFollow();
    if (adjacentToWord && !empty) {
      this.fail('a glob qualifier or extglob: a word directly followed by "("');
    }
    if (empty) this.parseSequence(')');
    else this.compound(seq, ')');
  }

  // A group, loop or condition; right after a function's name it is the function's body.
  private compound(seq: Sequence, end: string): void {
    const { functionName } = seq;
    const { commands } = this.context;
    const start = commands.length;
    seq.functionName = '';
    this.nested(seq, null, () => {
      this.parseSequence(end);
    });
    if (functionName === '') return;
    for (const cmd of commands.slice(start)) cmd.owner ||= functionName;
  }

  private finishCommand(seq: Sequence): void {
    const { cmd } = seq;
    seq.cmd = newCommand();
    seq.skipName = false;
    this.head = '';
    if (cmd.words.length === 0 && cmd.redirects.length === 0) return;
    cmd.owner = seq.functionName;
    seq.functionName = '';
    this.record(cmd, seq.pipe);
  }

  private record(cmd: RawCommand, pipe: Pipe): void {
    const { frames, commands } = this.context;
    cmd.pipes = [{ ...pipe }, ...frames.map((frame) => ({ ...frame.pipe }))];
    cmd.sure = this.top.sure && frames.length === 0 && cmd.owner === '';
    commands.push(cmd);
    for (const frame of frames) frame.subs?.push(cmd);
  }

  // `function name` is not a command, but rules need to know the name runs the body that follows.
  private recordFunctionName(seq: Sequence, name: Word): void {
    seq.functionName = name.text;
    this.record({ ...newCommand(), words: [name], definesFunction: true }, seq.pipe);
  }

  private redirect(seq: Sequence, operator: string): void {
    this.skipBlanks();
    const { text, quoted } = this.readWord(seq);
    const stripTabs = operator === '<<-';
    if (operator === '<<' || stripTabs) {
      const { cmd, pipe } = seq;
      this.pendingHeredocs.push({ delimiter: text, stripTabs, expands: !quoted, cmd, pipe: { ...pipe } });
    } else {
      (operator === '<<<' ? seq.cmd.heredocs : seq.cmd.redirects).push(text);
      if (OUTPUT_REDIRECTS.has(operator)) seq.cmd.outputs.push(text);
    }
  }

  private readHeredocBodies(): void {
    for (const heredoc of this.pendingHeredocs.splice(0)) {
      const body = this.readHeredoc(heredoc);
      heredoc.cmd.heredocs.push(body);
      if (heredoc.expands) this.child(body).expandHeredoc(heredoc);
    }
  }

  // An unquoted delimiter means the shell runs $(...) and backticks inside the body.
  private expandHeredoc({ cmd, pipe }: PendingHeredoc): void {
    const seq = newSequence(cmd, pipe, null);
    while (this.pos < this.src.length) {
      const { char } = this;
      if (char === '$') this.readDollar(seq, null);
      else if (char === '`') this.readBackticks(seq, null);
      else this.pos += char === '\\' ? 2 : 1;
    }
  }

  // In a body the shell expands, an escaped newline joins two lines before the delimiter is looked for. Only dash
  // compares unjoined lines. So a delimiter that was joined asks, as does one that never comes.
  private readHeredoc({ delimiter, stripTabs, expands, pipe }: PendingHeredoc): string {
    const start = this.pos;
    const pattern = expands ? /(?:\\[^]|[^\n])*/y : /[^\n]*/y;
    while (this.pos < this.src.length) {
      const from = this.pos;
      pattern.lastIndex = from;
      const raw = pattern.exec(this.src)?.[0] ?? '';
      this.pos += raw.length + 1;
      const line = raw.replace(/(\\[^\n])|\\\n/g, '$1');
      if (line.replace(stripTabs ? /^\t+/ : '', '') !== delimiter) continue;
      if (raw.includes('\n')) this.recordUnnamed(pipe);
      return this.src.slice(start, from - 1);
    }
    this.recordUnnamed(pipe);
    return this.src.slice(start);
  }

  private addWord(seq: Sequence): void {
    const word = this.readWord(seq);
    const next = this.char;
    if (isDescriptorPrefix(word, next)) return;
    if (opensArray(word, next)) this.readArray(seq, word);
    if (endsHead(this.head, word, seq.cmd.words)) {
      this.finishCommand(seq);
      this.afterCommand(seq, ';', false);
    }
    if (seq.skipName) {
      seq.skipName = false;
      this.recordFunctionName(seq, word);
    } else if (!word.quoted && seq.cmd.words.length === 0 && RESERVED_WORDS.has(word.text)) {
      this.addReservedWord(seq, word.text);
    } else {
      seq.cmd.words.push(word);
      this.lastWordEnd = this.pos;
      if (!word.quoted) this.noteTest(seq, word.text);
    }
  }

  private noteTest(seq: Sequence, text: string): void {
    if (text === '[[' && seq.cmd.words.length === 1) seq.inTest = true;
    if (text !== ']]' || !seq.inTest) return;
    seq.inTest = false;
    this.head = text;
  }

  // `arr=(rm -rf ~)` only assigns words, but a substitution among them still runs. The word keeps the items' source on
  // one line, without comments and indexes, so a command that runs the array can be judged.
  private readArray(seq: Sequence, word: Word): void {
    const items: string[] = [];
    const before = this.expansions;
    this.pos += 1;
    for (;;) {
      this.skipBlanks(/[ \t\n]/);
      const { char } = this;
      if (char === '') this.fail('an unterminated array assignment');
      if (char === ')') break;
      if (char === '#') this.pos = this.lineEnd();
      else if (this.atWordEnd()) this.fail('an operator inside an array assignment');
      else items.push(this.readArrayItem(seq));
    }
    this.pos += 1;
    word.text += `(${items.join(' ')})`;
    word.expands ||= this.expansions > before;
  }

  private readArrayItem(seq: Sequence): string {
    const start = this.pos;
    this.readWord(seq);
    return this.src.slice(start, this.pos).replace(ARRAY_INDEX, '');
  }

  private addReservedWord(seq: Sequence, word: string): void {
    const end = COMPOUND_ENDS.get(word);
    this.head = word;
    this.top.sure &&= word !== '!' && word !== 'coproc';
    if (end !== undefined) {
      this.compound(seq, end);
    } else if (word === seq.terminator) {
      seq.closed = true;
    } else {
      seq.skipName = word === 'function';
    }
  }
}

/**
 * Splits shell source into simple commands. A function's name is one too, with `definesFunction` set.
 * Throws ShellSyntaxError for source it cannot read the way every shell does.
 */
export function tokenize(source: string): RawCommand[] {
  const context: ParseContext = { commands: [], frames: [], pipelines: 0 };
  new Parser(source, context).parseSequence(null);
  return context.commands;
}
