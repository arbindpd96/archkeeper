import {
  createScanner,
  findNodeAtLocation,
  type Node,
  parse,
  type ParseError,
  parseTree,
  printParseErrorCode,
} from 'jsonc-parser';
import type { Finding } from './errors.js';
import { BYTE_ORDER_MARK } from './text.js';

/** A parsed JSON document, or the first syntax error in it. */
export type JsonResult =
  { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly finding: Finding };

const STRICT = { disallowComments: true, allowTrailingComma: false, allowEmptyContent: false };

/** A jsonc-parser error code in words, such as `property name expected`. */
export function parseErrorWords(error: ParseError['error']): string {
  return printParseErrorCode(error)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase();
}

/** The 1-based line and column of `offset` in `text`, as `line 3, column 7`. */
export function lineAndColumn(text: string, offset: number): string {
  const before = text.slice(0, offset);
  const line = before.split('\n').length;
  return `line ${String(line)}, column ${String(offset - before.lastIndexOf('\n'))}`;
}

/** The deepest nesting the kit hands to jsonc-parser, which recurses and overflows the stack past about 2,000 levels. */
export const MAX_NESTING = 500;

const CLOSERS: Readonly<Record<string, string>> = { '[': ']', '{': '}' };

/**
 * The offset of the first bracket that nests a JSON text deeper than {@link MAX_NESTING}, or undefined when none
 * does. Brackets in strings and comments don't count, and neither does a closing one that closes nothing.
 */
export function tooDeepAt(text: string): number | undefined {
  const scanner = createScanner(text);
  const awaited: string[] = [];
  while (scanner.getPosition() < text.length) {
    scanner.scan();
    const first = text.charAt(scanner.getTokenOffset());
    const closer = CLOSERS[first];
    if (closer !== undefined) awaited.push(closer);
    else if (first === awaited.at(-1)) awaited.pop();
    if (awaited.length > MAX_NESTING) return scanner.getTokenOffset();
  }
  return undefined;
}

/** What is wrong with a JSON text that nests deeper than {@link MAX_NESTING}, and where, or undefined when none does. */
export function nestingFinding(text: string): Finding | undefined {
  const offset = tooDeepAt(text);
  if (offset === undefined) return undefined;
  const problem = `nests more than ${String(MAX_NESTING)} levels deep`;
  return { location: lineAndColumn(text, offset), problem, hint: 'fix the JSON at that spot' };
}

// JSON.parse names no position for some errors (`Unexpected token '}', "…" is not valid JSON`), so the
// location comes from jsonc-parser. The value itself comes from JSON.parse, which keeps a `__proto__` key
// as plain data instead of setting the prototype of the object it builds.
function syntaxFinding(text: string, fallback: string): Finding {
  const errors: ParseError[] = [];
  parse(text, errors, STRICT);
  const [first] = errors;
  if (first === undefined) {
    return { location: '', problem: `is not valid JSON (${fallback})`, hint: 'fix the JSON syntax' };
  }
  return {
    location: lineAndColumn(text, first.offset),
    problem: `is not valid JSON (${parseErrorWords(first.error)})`,
    hint: 'fix the JSON at that spot; JSON allows no comments and no trailing commas',
  };
}

/**
 * Parses a JSON document, ignoring a leading byte-order mark, and locates the first error when it is invalid or
 * nests too deep, which JSON.parse accepts but writing the value back would not survive.
 */
export function parseJson(text: string): JsonResult {
  const source = text.startsWith(BYTE_ORDER_MARK) ? text.slice(1) : text;
  const deep = nestingFinding(source);
  if (deep !== undefined) return { ok: false, finding: deep };
  try {
    return { ok: true, value: JSON.parse(source) as unknown };
  } catch (error) {
    return {
      ok: false,
      finding: syntaxFinding(source, error instanceof Error ? error.message : String(error)),
    };
  }
}

export { isRecord } from './text.js';

/**
 * The root object of a JSON text read leniently, as Claude Code reads its settings: comments allowed, a leading
 * byte-order mark aside and syntax errors tolerated; undefined when the text holds no JSON object.
 */
export function lenientRoot(text: string | undefined): Node | undefined {
  const body = text?.startsWith(BYTE_ORDER_MARK) === true ? text.slice(1) : text;
  const root = body === undefined ? undefined : parseTree(body);
  return root?.type === 'object' ? root : undefined;
}

/** Whether a JSON text, read as {@link lenientRoot} reads it, holds `true` at a path of keys. */
export function isTrueAt(text: string | undefined, ...keys: readonly string[]): boolean {
  const root = lenientRoot(text);
  return root !== undefined && findNodeAtLocation(root, [...keys])?.value === true;
}
