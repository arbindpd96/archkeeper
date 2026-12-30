import type { Node } from 'jsonc-parser';
import { entriesOf } from '../inspect/json-nodes.js';
import { TokenTree } from './groups.js';
import { MAX_CHAIN, type Work } from './misread.js';
import type { Names } from './outline.js';
import { isReserved, targetNames } from './references.js';
import { pathLength } from './walk.js';

/** How many more references the value of one token is followed through. */
interface Steps {
  left: number;
}

/**
 * What the tokens of one file stand for, references and inherited tokens resolved but nothing checked: for the types
 * outside the format, whose values the reader leaves alone.
 */
export class RawValues {
  readonly #tree: TokenTree;

  constructor(root: Node, work: Work) {
    this.#tree = new TokenTree(root, work);
  }

  /**
   * The value of the token at a path, to compare with that of another file; undefined where none is found. A reference
   * past the first {@link MAX_CHAIN}, as in a circle, stays as it is written.
   */
  at(names: Names): unknown {
    return this.#tokenAt(names, { left: MAX_CHAIN });
  }

  #tokenAt(names: Names, steps: Steps): unknown {
    this.#tree.spend(pathLength(names));
    const node = this.#tree.locate(names)?.layers[0];
    if (node === undefined) return undefined;
    const members = this.#tree.membersOf(node);
    const value = members.get('$value') ?? members.get('$ref');
    return value === undefined ? undefined : this.#valueOf(value, steps);
  }

  #valueOf(node: Node, steps: Steps): unknown {
    if (node.type === 'array') return (node.children ?? []).map((item) => this.#valueOf(item, steps));
    if (node.type !== 'object') return this.#plainValue(node, steps);
    this.#tree.spend();
    const entries = entriesOf(node).map(({ key, value }) => [key, this.#valueOf(value, steps)] as const);
    const [first] = entries;
    return entries.length === 1 && first?.[0] === '$ref' ? first[1] : Object.fromEntries(entries);
  }

  #plainValue(node: Node, steps: Steps): unknown {
    this.#tree.spend(node.length);
    const names = node.type === 'string' ? targetNames(node) : [];
    if (names.length === 0 || steps.left === 0) return node.value;
    steps.left -= 1;
    const target = this.#tokenAt(names, steps);
    const isPart = String(node.value)
      .replace(/\/\$value$/, '')
      .split('/')
      .some(isReserved);
    return isPart ? [node.value, target] : target;
  }
}
