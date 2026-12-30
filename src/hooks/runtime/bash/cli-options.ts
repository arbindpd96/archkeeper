import { splitAtEquals, type ValueOptions } from '../shell/syntax.js';

/** Arguments split GNU-style. */
export interface ParsedOptions {
  readonly short: Set<string>;
  readonly long: Set<string>;
  /** Each option that took a value, with the value. */
  readonly values: [name: string, value: string][];
  readonly operands: string[];
  afterDashes: string[];
}

function readLongOption(
  arg: string,
  next: string | undefined,
  spec: ValueOptions,
  parsed: ParsedOptions,
): number {
  const [name, value] = splitAtEquals(arg);
  parsed.long.add(name);
  if (value !== undefined) parsed.values.push([name, value]);
  if (value !== undefined || spec.long?.includes(name) !== true) return 0;
  parsed.values.push([name, next ?? '']);
  return 1;
}

function readOption(
  arg: string,
  next: string | undefined,
  spec: ValueOptions,
  parsed: ParsedOptions,
): number {
  if (arg.startsWith('--')) return readLongOption(arg, next, spec, parsed);
  for (let at = 1; at < arg.length; at += 1) {
    const letter = arg[at] ?? '';
    parsed.short.add(letter);
    if (spec.short?.includes(letter) !== true) continue;
    const attached = arg.slice(at + 1);
    parsed.values.push([`-${letter}`, attached || (next ?? '')]);
    return attached ? 0 : 1;
  }
  return 0;
}

/**
 * Splits arguments GNU-style into `short` flags, `long` option names, `values`, `operands` and `afterDashes`.
 * `spec` lists the options that take a value.
 */
export function parseOptions(args: readonly string[], spec: ValueOptions = {}): ParsedOptions {
  const parsed: ParsedOptions = {
    short: new Set(),
    long: new Set(),
    values: [],
    operands: [],
    afterDashes: [],
  };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    if (arg === '--') {
      parsed.afterDashes = args.slice(index + 1);
      break;
    }
    if (arg.length > 1 && arg.startsWith('-')) index += readOption(arg, args[index + 1], spec, parsed);
    else parsed.operands.push(arg);
  }
  return parsed;
}

/** Tells whether `-f` or `--force` is set. */
export function forces({ short, long }: ParsedOptions): boolean {
  return short.has('f') || long.has('--force');
}

/** Every operand, before and after `--`. */
export function allOperands({ operands, afterDashes }: ParsedOptions): string[] {
  return [...operands, ...afterDashes];
}

/** The values given to an option, under any of its names. */
export function valuesOf({ values }: ParsedOptions, names: readonly string[]): string[] {
  return values.filter(([name]) => names.includes(name)).map(([, value]) => value);
}

/** Tells whether a long option was given in full or as an abbreviation at least `shortest` characters long. */
export function hasLong(options: ParsedOptions, name: string, shortest = name.length): boolean {
  return [...options.long].some((given) => given.length >= shortest && name.startsWith(given));
}

/** Tells whether an option was given as one of its letters or, as `hasLong` reads it, by its long name. */
export function isSet(options: ParsedOptions, letters: string, name: string, shortest: number): boolean {
  return [...options.short].some((given) => letters.includes(given)) || hasLong(options, name, shortest);
}
