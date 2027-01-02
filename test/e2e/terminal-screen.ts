const ESC = '\u001b';
/** A whole escape sequence at the start of a text: CSI, OSC up to its end, a character set, or one letter. */
const SEQUENCE = new RegExp(
  `^${ESC}(?:\\[([0-9;?<=>]*)[ -/]*([@-~])|\\][^\\u0007${ESC}]*(?:\\u0007|${ESC}\\\\)|[()][A-Z0-9]|[^\\[\\]()])`,
);

type Row = string[];

/**
 * What stands on a terminal after all a program printed, also above the window.
 * Windows' pseudo-console draws the screen anew and moves the cursor in place of printing spaces.
 * So its output is no text until it is laid out like this.
 */
export class TerminalScreen {
  readonly #columns: number;
  readonly #rows: number;
  readonly #above: Row[] = [];
  readonly #window: Row[];
  #row = 0;
  #column = 0;
  #saved: readonly [row: number, column: number] = [0, 0];
  #rest = '';

  constructor(columns: number, rows: number) {
    this.#columns = columns;
    this.#rows = rows;
    this.#window = Array.from({ length: rows }, () => []);
  }

  /** Takes the next output; a sequence that is not whole yet waits for the rest of it. */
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
    if (whole === `${ESC}7` || command === 's') this.#saved = [this.#row, this.#column];
    if (whole === `${ESC}8` || command === 'u') this.#moveTo(...this.#saved);
    if (command === '' || /[?<=>]/.test(parameters)) return;
    const [first = 0, second = 0] = parameters.split(';').map(Number);
    const moved = this.#movedBy(command, Math.max(1, first), Math.max(1, second));
    if (moved !== undefined) this.#moveTo(...moved);
    else this.#erase(command, first);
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

  #erase(command: string, amount: number): void {
    const row = this.#window[this.#row] ?? [];
    const empty = Array.from(
      { length: Math.min(Math.max(1, amount), this.#rows - this.#row) },
      (): Row => [],
    );
    if (command === 'L') this.#window.splice(this.#row, 0, ...empty);
    if (command === 'M') this.#window.splice(this.#row, empty.length);
    if (command === 'M') this.#window.push(...empty);
    this.#window.length = this.#rows;
    if (command === 'X') this.#blank(row, this.#column, this.#column + Math.max(1, amount));
    if (command === 'K') this.#eraseInLine(row, amount);
    if (command !== 'J') return;
    if (amount < 2) this.#eraseInLine(row, amount);
    this.#window.forEach((other, at) => {
      if (amount >= 2 || (amount === 0 ? at > this.#row : at < this.#row)) other.length = 0;
    });
  }

  #eraseInLine(row: Row, amount: number): void {
    if (amount === 0) row.length = Math.min(row.length, this.#column);
    else this.#blank(row, 0, amount === 1 ? this.#column + 1 : row.length);
  }

  #blank(row: Row, from: number, to: number): void {
    for (let at = from; at < Math.min(to, row.length); at += 1) row[at] = ' ';
  }
}
