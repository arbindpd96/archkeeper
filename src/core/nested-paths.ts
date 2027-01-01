import { pathsIn } from './rule-paths.js';

// A quoted string, a line that holds something, a flow bracket, or an anchor or alias.
const YAML_PART =
  /(?<=[\s[{,:-])(?:"(?:[^"\\]|\\.)*"|'[^']*')|\n[ \t]*(?=\S)|[[\]{}]|(?<=[\s[{,:-])[&*][^\s[\]{},]+/g;

/** A YAML node being read: the anchor on it, and the indent its lines go past unless it is a flow collection. */
interface OpenNode {
  readonly anchor: string | undefined;
  readonly indent: number | undefined;
}

/** Follows the parts of a YAML value and says when an alias sits inside the node its own anchor names. */
class NestingReader {
  readonly #open: OpenNode[] = [];
  readonly #anchors = new Set<string>();
  #pending: { readonly name: string; readonly end: number } | undefined;
  #indent = -1;

  /** Reads the part that starts at `start` of `value`; true for an alias to a node it is in. */
  nests(part: string, start: number, value: string): boolean {
    const anchor = this.#pending;
    this.#pending = undefined;
    const name =
      anchor !== undefined && value.slice(anchor.end, start).trim() === '' ? anchor.name : undefined;
    if (part.startsWith('\n')) this.#line(part.length - 1, name);
    else if (part === '[' || part === '{') this.#enter({ anchor: name, indent: undefined });
    else if (part === ']' || part === '}') this.#leaveFlow();
    else if (part.startsWith('&')) this.#pending = { name: part.slice(1), end: start + part.length };
    return part.startsWith('*') && this.#anchors.has(part.slice(1));
  }

  #enter(node: OpenNode): void {
    this.#open.push(node);
    if (node.anchor !== undefined) this.#anchors.add(node.anchor);
  }

  #leave(): OpenNode | undefined {
    const node = this.#open.pop();
    if (node?.anchor !== undefined) this.#anchors.delete(node.anchor);
    return node;
  }

  #leaveFlow(): void {
    let left = this.#leave();
    while (left?.indent !== undefined) left = this.#leave();
  }

  #line(indent: number, anchor: string | undefined): void {
    if (anchor !== undefined) this.#enter({ anchor, indent: this.#indent });
    while (this.#isClosedBy(indent)) this.#leave();
    this.#indent = indent;
  }

  #isClosedBy(indent: number): boolean {
    const top = this.#open.at(-1);
    return top?.indent !== undefined && indent <= top.indent;
  }
}

/**
 * Where the `paths:` of a YAML frontmatter first refers to a node it is in, as `paths: &x [*x]` does.
 * Claude Code may skip such a file (reference §2.1). An alias without its anchor, such as an unquoted glob, is none.
 */
export function nestedPathsOffset(yaml: string): number | undefined {
  const paths = pathsIn(yaml);
  if (paths === undefined) return undefined;
  const { from, value } = paths;
  const reader = new NestingReader();
  for (const part of value.matchAll(YAML_PART)) {
    if (reader.nests(part[0], part.index, value)) return from + part.index;
  }
  return undefined;
}
