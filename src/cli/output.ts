import { styleText } from 'node:util';
import { ArchkeeperError } from '../core/errors.js';
import { escapeUnprintable, UNPRINTABLE } from '../core/text.js';
import { reasonOf } from './thrown.js';

/** A `node:util` styleText format, such as `red` or `['bold', 'green']`. */
export type StyleFormat = Parameters<typeof styleText>[0];

/** Which output stream a text is for. */
export type Stream = 'stdout' | 'stderr';

/** Where the CLI writes; tests pass collectors instead of the process streams. */
export interface CliOutput {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  /** Styles text for a stream, or returns it plain; without it the CLI prints no colour. */
  readonly style?: (format: StyleFormat, text: string, stream: Stream) => string;
  /** How many characters a line of stdout's terminal holds; undefined or 0 when it is no terminal or does not say. */
  readonly columns?: number | undefined;
}

/**
 * The process streams, styled by `node:util` styleText, which leaves out colour when a stream is not a terminal
 * and honours NO_COLOR and FORCE_COLOR (#26).
 */
export const PROCESS_OUTPUT: CliOutput = {
  stdout: (text) => {
    process.stdout.write(text);
  },
  stderr: (text) => {
    process.stderr.write(text);
  },
  style: (format, text, stream) => styleText(format, text, { stream: process[stream] }),
  // Read at each use, since the window can change its size; Node.js leaves it out when stdout is a pipe or a file.
  get columns() {
    return process.stdout.columns;
  },
};

/**
 * One line of text broken at spaces to fit `columns`, or as it is without a width. The first `whole` characters and any
 * longer word stay in one piece. Later lines are indented, so no name in the text can pass for a line of its own.
 */
export function folded(text: string, columns = 0, whole = 0): string {
  if (columns <= 0 || text.length <= columns) return text;
  const [first = '', ...words] = text.slice(whole).split(' ');
  let line = text.slice(0, whole) + first;
  const lines: string[] = [];
  for (const word of words) {
    const longer = `${line} ${word}`;
    if (longer.length > columns) lines.push(line);
    line = longer.length > columns ? `  ${word}` : longer;
  }
  return [...lines, line].join('\n');
}

// Windows reports some closed pipes as EOF.
const CLOSED_PIPE = new Set<string | undefined>(['EPIPE', 'EOF']);

/**
 * Lets a run finish after the reader of a stream has gone, as `| head` does: the rest of the text is dropped, and
 * the exit code stays that of the work. Any other error of a stream still ends the process.
 */
export function outliveClosedPipes(streams: readonly NodeJS.EventEmitter[]): void {
  for (const stream of streams) {
    stream.on('error', (error: NodeJS.ErrnoException) => {
      if (!CLOSED_PIPE.has(error.code)) throw error;
    });
  }
}

/** A report on its way to {@link jsonLine}, which only reads it, so lists go in without a copy. */
export type Printed<Value> = Value extends readonly (infer Item)[]
  ? readonly Printed<Item>[]
  : Value extends object
    ? { readonly [Key in keyof Value]: Printed<Value[Key]> }
    : Value;

const UNPRINTABLE_IN_JSON = new RegExp(`[${UNPRINTABLE}]`, 'gu');

// A character past U+FFFF, such as a tag character, is two UTF-16 code units; each gets its own escape.
const codeUnitEscapes = (character: string): string =>
  character
    .split('')
    .map((unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, '0')}`)
    .join('');

/**
 * One line of JSON for `--json`: `value` stringified with every {@link UNPRINTABLE} character written as `\u`
 * escapes of all its code units, so the line prints plainly and parses back to the very same strings.
 */
export function jsonLine(value: unknown): string {
  return `${JSON.stringify(value).replace(UNPRINTABLE_IN_JSON, codeUnitEscapes)}\n`;
}

/** Styles `text` for `stream` when the output can, else returns it as is. */
export function styled(
  output: CliOutput,
  format: StyleFormat,
  text: string,
  stream: Stream = 'stdout',
): string {
  return output.style === undefined ? text : output.style(format, text, stream);
}

function problemAndHint(error: ArchkeeperError): [string, string] {
  const split = error.message.indexOf('\nTry: ');
  if (split === -1) return [error.message, error.hint];
  return [error.message.slice(0, split), error.message.slice(split + '\nTry: '.length)];
}

function unexpected(error: unknown): [string, string] {
  return [`unexpected error: ${reasonOf(error)}`, 'run again with --debug to see where it failed'];
}

/**
 * Prints an error on stderr (#26): an ArchkeeperError as its one line and a `Try:` line, anything else as one line
 * that says to run again with --debug. The stack trace follows only with `debug`. Every line is escaped, since a
 * message can echo a path or key read from a file.
 */
export function printError(output: CliOutput, error: unknown, debug: boolean): void {
  const [problem, hint] = error instanceof ArchkeeperError ? problemAndHint(error) : unexpected(error);
  const label = styled(output, ['bold', 'red'], 'Error:', 'stderr');
  output.stderr(`${label} ${escapeUnprintable(problem)}\nTry: ${escapeUnprintable(hint)}\n`);
  if (debug && error instanceof Error && error.stack !== undefined) {
    output.stderr(`${error.stack.split('\n').map(escapeUnprintable).join('\n')}\n`);
  }
}
