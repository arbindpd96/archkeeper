const ESC = '\u001b';
/** A whole escape sequence at the start of a text: CSI, OSC up to its end, a character set, or one letter. */
const SEQUENCE = new RegExp(
  `^${ESC}(?:\\[([0-9;?<=>]*)[ -/]*([@-~])|\\][^\\u0007${ESC}]*(?:\\u0007|${ESC}\\\\)|[()][A-Z0-9]|[^\\[\\]()])`,
);
/** What changes no sign on the screen: colours, modes, and questions to the terminal. */
const HARMLESS = new RegExp(`^${ESC}(?:\\[[0-9;?<=>]*[mhltcnq]|\\]|[()=>])`);

type Row = string[];

/**
 * What stands on a terminal after all a program printed, also above the window, on every system.
 * Windows' pseudo-console draws the screen anew and moves the cursor in place of printing spaces.
 * So its output is no text until it is laid out like this.
 */
export class TerminalScreen {
  readonly #columns: number;
  readonly #rows: number;
  #above: Row[] = [];
  readonly #window: Row[];
  #row = 0;
  #column = 0;
  #saved: readonly [row: number, column: number] = [0, 0];
  #rest = '';
  #isCursorShown = true;

  constructor(columns: number, rows: number) {
    this.#columns = columns;
    this.#rows = rows;
    this.#window = Array.from({ length: rows }, () => []);
  }

  get isCursorShown(): boolean {
    return this.#isCursorShown;
  }

  /**
   * Takes the next output; a sequence that is not whole yet waits for the rest of it.
   * Throws for a sequence it does not know, since the text would be wrong from there on.
   */
  write(output: string): void {
    let left = this.#rest + output;
    this.#rest = '';
    while (left !== '') {
      if (!left.startsWith(ESC)) {
        const [sign = ''] = left;
        this.#print(sign);
        left = left.slice(sign.length);
        continue;
      }
      const [whole, parameters = '', command = ''] = SEQUENCE.exec(left) ?? [];
      if (whole === undefined) {
        this.#rest = left;
        return;
      }
      this.#obey(whole, parameters, command);
      left = left.slice(whole.length);
    }
  }

  /** All lines without the spaces at their ends, and without the empty lines below the last one. */
  text(): string {
    const lines = [...this.#above, ...this.#window].map((row) => row.join('').trimEnd());
    return lines.join('\n').trimEnd();
  }

  #print(sign: string): void {
    if (sign === '\r') this.#column = 0;
    else if (sign === '\n') this.#lineFeed();
    else if (sign === '\b') this.#column = Math.max(0, this.#column - 1);
    else if (sign >= ' ') this.#put(sign);
  }

  // A full line wraps only once another sign comes, as on a real terminal.
  #put(sign: string): void {
    if (this.#column >= this.#columns) {
      this.#column = 0;
      this.#lineFeed();
    }
    const row = this.#window[this.#row] ?? [];
    while (row.length < this.#column) row.push(' ');
    row[this.#column] = sign;
    this.#column += 1;
  }

  #lineFeed(): void {
    if (this.#row < this.#rows - 1) {
      this.#row += 1;
      return;
    }
    this.#above.push(...this.#window.splice(0, 1));
    this.#window.push([]);
  }

  #moveTo(row: number, column: number): void {
    this.#row = Math.min(Math.max(0, row), this.#rows - 1);
    this.#column = Math.min(Math.max(0, column), this.#columns - 1);
  }

  #obey(whole: string, parameters: string, command: string): void {
    if (parameters === '?25') this.#isCursorShown = command === 'h';
    if (HARMLESS.test(whole)) return;
    const [first = 0, second = 0] = parameters.split(';').map(Number);
    const moved = this.#movedBy(command, Math.max(1, first), Math.max(1, second));
    if (moved !== undefined) this.#moveTo(...moved);
    else if (this.#keepPlace(whole, command) || this.#changeLine(command, first)) return;
    else if (!this.#changeWindow(command, first)) {
      throw new Error(`The screen does not know ${JSON.stringify(whole)}: teach it, or the text is wrong.`);
    }
  }

  /** Notes where the cursor is or goes back there; false for a command that does something else. */
  #keepPlace(whole: string, command: string): boolean {
    if (whole === `${ESC}7` || command === 's') this.#saved = [this.#row, this.#column];
    else if (whole === `${ESC}8` || command === 'u') this.#moveTo(...this.#saved);
    else return false;
    return true;
  }

  #movedBy(command: string, first: number, second: number): readonly [number, number] | undefined {
    const [row, column] = [this.#row, this.#column];
    const moves: Readonly<Record<string, readonly [number, number]>> = {
      A: [row - first, column],
      B: [row + first, column],
      C: [row, column + first],
      D: [row, column - first],
      E: [row + first, 0],
      F: [row - first, 0],
      G: [row, first - 1],
      H: [first - 1, second - 1],
      d: [first - 1, column],
      f: [first - 1, second - 1],
    };
    return moves[command];
  }

  /** Erases signs of the cursor's line; false for a command that does something else. */
  #changeLine(command: string, amount: number): boolean {
    if (command === 'X') this.#blank(this.#column, this.#column + Math.max(1, amount));
    else if (command === 'K') this.#eraseInLine(amount);
    else return false;
    return true;
  }

  /** Erases, puts in or takes out whole lines; false for a command that does something else. */
  #changeWindow(command: string, amount: number): boolean {
    const count = Math.min(Math.max(1, amount), this.#rows - this.#row);
    const empty = Array.from({ length: count }, (): Row => []);
    if (command === 'J') this.#eraseWindow(amount);
    else if (command === 'L') {
      this.#window.splice(this.#row, 0, ...empty);
      this.#window.length = this.#rows;
    } else if (command === 'M') {
      this.#window.splice(this.#row, count);
      this.#window.push(...empty);
    } else return false;
    return true;
  }

  // 0 is from the cursor on, 1 up to the cursor, 2 the whole window, and 3 only what scrolled out of it.
  #eraseWindow(amount: number): void {
    if (amount === 3) {
      this.#above = [];
      return;
    }
    if (amount < 2) this.#eraseInLine(amount);
    this.#window.forEach((row, at) => {
      if (amount === 2 || (amount === 0 ? at > this.#row : at < this.#row)) row.length = 0;
    });
  }

  #eraseInLine(amount: number): void {
    const row = this.#window[this.#row] ?? [];
    if (amount === 0) row.length = Math.min(row.length, this.#column);
    else this.#blank(0, amount === 1 ? this.#column + 1 : row.length);
  }

  #blank(from: number, to: number): void {
    const row = this.#window[this.#row] ?? [];
    for (let at = from; at < Math.min(to, row.length); at += 1) row[at] = ' ';
  }
}
