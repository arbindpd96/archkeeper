import type { Node } from 'jsonc-parser';
import { entriesOf } from '../inspect/json-nodes.js';
import { isReserved } from './references.js';

/** The names on the way from the root of a token file to a token, a group or one of its properties. */
export type Names = readonly string[];

/** Whether an object holds tokens and is none itself. */
export function isGroup(node: Node, members = membersIn(node)): boolean {
  const isAlias = members.has('$ref') && [...members.keys()].every(isReserved);
  return node.type === 'object' && !members.has('$value') && !isAlias;
}

function membersIn(node: Node): ReadonlyMap<string, Node> {
  return new Map(entriesOf(node).map(({ key, value }) => [key, value]));
}

/** The paths of the tokens written in a node, or of whatever stands in a token's place. */
export function namesIn(node: Node, names: Names = []): Names[] {
  const children = isGroup(node) ? entriesOf(node).filter(({ key }) => !isReserved(key)) : [];
  if (children.length === 0) return names.length === 0 ? [] : [names];
  return children.flatMap(({ key, value }) => namesIn(value, [...names, key]));
}

/** A token file as it is written, without what groups inherit. */
export class Outline {
  readonly root: Node;
  readonly #members = new Map<Node, ReadonlyMap<string, Node>>();
  readonly #groups = new Map<Node, boolean>();

  constructor(root: Node) {
    this.root = root;
  }

  membersOf(node: Node): ReadonlyMap<string, Node> {
    const known = this.#members.get(node);
    if (known !== undefined) return known;
    const members = membersIn(node);
    this.#members.set(node, members);
    return members;
  }

  /** Whether an object holds tokens and is none itself, found out once for each. */
  isGroup(node: Node): boolean {
    const known = this.#groups.get(node) ?? isGroup(node, this.membersOf(node));
    this.#groups.set(node, known);
    return known;
  }

  /** The path of the first token on the way along a path. */
  tokenOn(names: Names): Names | undefined {
    const paths = names.map((_, index) => names.slice(0, index + 1));
    return paths.find((path) => {
      const node = this.at(path);
      return node !== undefined && !this.isGroup(node);
    });
  }

  /** What is written at a path. */
  at(names: Names): Node | undefined {
    let node: Node | undefined = this.root;
    for (const name of names) node = node === undefined ? undefined : this.membersOf(node).get(name);
    return node;
  }
}
