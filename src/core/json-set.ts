import { findNodeAtLocation, type Node, parseTree } from 'jsonc-parser';
import { formattingOf } from './json-entries.js';

interface Layout {
  readonly indent: string;
  readonly eol: string;
}

function layoutOf(text: string): Layout {
  const { insertSpaces, tabSize = 2, eol = '\n' } = formattingOf(text);
  return { indent: insertSpaces === false ? '\t' : ' '.repeat(tabSize), eol };
}

function printed(value: unknown, depth: number, { indent, eol }: Layout): string {
  return JSON.stringify(value, null, indent).replaceAll('\n', eol + indent.repeat(depth));
}

// The deepest value on `path` that is there, and how many of its keys lead to it.
function deepest(root: Node, path: readonly string[]): [node: Node, depth: number] {
  for (let depth = path.length; depth > 0; depth -= 1) {
    const node = findNodeAtLocation(root, path.slice(0, depth));
    if (node !== undefined) return [node, depth];
  }
  return [root, 0];
}

/**
 * The JSON text with the value at `path` set, laid out as the text is, and every other byte as it was, where
 * jsonc-parser's own edit formats each line it touches again. A missing key goes to the end of its object, with the
 * objects that lead to it.
 */
export function withValue(text: string, path: readonly string[], value: unknown): string {
  const root = parseTree(text);
  if (root === undefined) return text;
  const layout = layoutOf(text);
  const [node, depth] = deepest(root, path);
  const [key, ...below] = path.slice(depth);
  const nested = below.reduceRight<unknown>((inner, name) => ({ [name]: inner }), value);
  const last = node.type === 'object' && key !== undefined ? node.children?.at(-1) : undefined;
  if (last === undefined || key === undefined) {
    const whole = key === undefined ? nested : { [key]: nested };
    return text.slice(0, node.offset) + printed(whole, depth, layout) + text.slice(node.offset + node.length);
  }
  const end = last.offset + last.length;
  const line = layout.eol + layout.indent.repeat(depth + 1);
  const added = `,${line}${JSON.stringify(key)}: ${printed(nested, depth + 1, layout)}`;
  return text.slice(0, end) + added + text.slice(end);
}
