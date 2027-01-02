import { assignmentsOf } from './syntax.js';
import type { RawCommand } from './types.js';

/** Follows the operators between the commands at the top level of a line, and so which of them surely run. */
export class Statements {
  /** Whether the next command runs for certain. */
  sure = true;
  private seen = 0;
  private start = 0;

  /** Takes in an operator and what it says of the `commands` before it: a pipe or `&` runs them in another shell. */
  link(operator: string, commands: readonly RawCommand[]): void {
    const { length } = commands;
    // A line break right after another operator ends nothing.
    if (operator === '\n' && length === this.seen) return;
    this.seen = length;
    if (operator === '&&') {
      const last = commands.at(-1);
      this.sure = last?.sure === true && assignmentsOf(last).length > 0;
    } else if (operator.startsWith('|')) {
      this.sure = false;
      if (operator !== '||') this.leave(commands, length - 1);
    } else {
      if (operator === '&') this.leave(commands, this.start);
      this.sure = true;
      this.start = length;
    }
  }

  private leave(commands: readonly RawCommand[], from: number): void {
    for (const command of commands.slice(from)) command.sure = false;
  }
}
