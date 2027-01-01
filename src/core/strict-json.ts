import { type Node, type ParseError, parseTree } from 'jsonc-parser';
import { duplicateKey } from './json-entries.js';
import { MAX_NESTING, parseErrorWords, tooDeepAt } from './json.js';
import { withoutBom } from './text.js';
import { linesAt } from './token-places.js';

/** Why a text could not be read exactly, in the kit's own words. */
export interface Unread {
  readonly ok: false;
  readonly line: number | null;
  /** The reason in a word, such as `two-readers`. */
  readonly reason: string;
  readonly problem: string;
}

/** A JSON object that every reader reads the same way. */
export interface StrictJson {
  readonly ok: true;
  /** The root object as jsonc-parser gives it; no object in it holds a key twice. */
  readonly root: Node;
  /** The line a node starts on, counted from 1. */
  readonly lineOf: (node: Node) => number;
}

const STRICT = { disallowComments: true, allowTrailingComma: false, allowEmptyContent: false };

function unread(text: string, offset: number, reason: string, problem: string): Unread {
  const line = linesAt(text, [offset])[0] ?? null;
  return { ok: false, line, reason, problem };
}

function lineBreaks(text: string): number[] {
  const breaks: number[] = [];
  for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) breaks.push(at);
  return breaks;
}

// A binary search: a file of thousands of findings would otherwise be read from its start for each of them.
function lineLookup(text: string): (node: Node) => number {
  const breaks = lineBreaks(text);
  return ({ offset }) => {
    let from = 0;
    let to = breaks.length;
    while (from < to) {
      const middle = Math.floor((from + to) / 2);
      if ((breaks[middle] ?? 0) < offset) from = middle + 1;
      else to = middle;
    }
    return from + 1;
  };
}

/**
 * Reads a configuration file of the inspected folder, a leading byte-order mark aside. Anything two readers could read
 * differently is not interpreted (ADR-0020, R5): a comment, a trailing comma, a key given twice, or deep nesting.
 */
export function readStrictJson(text: string): StrictJson | Unread {
  // A carriage return alone ends a line too; both characters are the same white space to JSON.
  const body = withoutBom(text).replace(/\r(?!\n)/g, '\n');
  const deep = tooDeepAt(body);
  if (deep !== undefined) {
    return unread(body, deep, 'too-deep', `it nests more than ${String(MAX_NESTING)} levels deep.`);
  }
  const errors: ParseError[] = [];
  const root = parseTree(body, errors, STRICT);
  const [first] = errors;
  if (first !== undefined) {
    const words = parseErrorWords(first.error);
    return unread(body, first.offset, 'not-json', `it is not strict JSON (${words}), so readers may differ.`);
  }
  if (root?.type !== 'object') {
    return unread(body, root?.offset ?? 0, 'not-an-object', 'it holds no JSON object.');
  }
  const repeated = duplicateKey(root);
  if (repeated !== undefined) {
    const problem = 'an object in it holds one key twice, and readers differ on which one counts.';
    return unread(body, repeated.offset, 'two-readers', problem);
  }
  return { ok: true, root, lineOf: lineLookup(body) };
}
