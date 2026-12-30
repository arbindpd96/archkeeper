import type { Node } from 'jsonc-parser';
import { shownPath } from '../inspect/shown.js';
import type { TokenTree } from './groups.js';
import { CIRCLE, MAX_CHAIN, Misread } from './misread.js';
import { type Reference, referenceIn } from './references.js';
import { type Shape, TYPES } from './types.js';

/** A token where it stands in the file, or where a group inherits it. */
export interface PlacedToken {
  readonly names: readonly string[];
  readonly node: Node;
  /** The `$type` of the nearest group that has one. */
  readonly groupType: string | undefined;
}

/** The key of a token in an index; names may hold any character, so they are not only joined. */
export function tokenKey(names: readonly string[]): string {
  return JSON.stringify(names);
}

/** What a token says: its type, and its value with every reference resolved. */
export interface TokenValue {
  readonly type: string;
  /** Undefined for a type that is not in the format, whose value is not checked. */
  readonly value: unknown;
}

// A failure behind a reference is told where the reference stands, since that is the token being read.
function behind<Result>({ node, shown }: Reference, step: () => Result): Result {
  try {
    return step();
  } catch (error) {
    if (!(error instanceof Misread) || error.circular) throw error;
    throw new Misread(node, `refers to ${shown()}, which is not understood or does not fit there`);
  }
}

/** Reads the types and values of the tokens in an index, and throws {@link Misread} for one it does not understand. */
export class ValueReader {
  readonly #tree: TokenTree;
  readonly #index: ReadonlyMap<string, PlacedToken>;
  readonly #active = new Set<Node>();

  constructor(tree: TokenTree, tokens: readonly PlacedToken[]) {
    this.#tree = tree;
    this.#index = new Map(tokens.map((token) => [tokenKey(token.names), token]));
  }

  /** The type and the resolved value of one token. */
  read(token: PlacedToken): TokenValue {
    const type = this.#typeOf(token);
    return { type, value: TYPES.has(type) ? this.#valueAt(this.#valueNode(token), type) : undefined };
  }

  /** The type that a token or its group declares. It follows no reference, so that a broken chain is not walked again. */
  declaredType({ node, groupType }: PlacedToken): string | undefined {
    const own: unknown = this.#tree.membersOf(node).get('$type')?.value;
    return typeof own === 'string' ? own : groupType;
  }

  /** Takes a step at a node, whose text or that of its `$ref` is read there, and refuses to come there again inside it. */
  #within<Result>(node: Node, step: () => Result, read = node): Result {
    const written = this.#tree.membersOf(read).get('$ref') ?? read;
    this.#tree.spend(String(written.value ?? '').length + (read.children?.length ?? 0));
    if (this.#active.has(node) || this.#active.size >= MAX_CHAIN) throw new Misread(node, CIRCLE, true);
    this.#active.add(node);
    try {
      return step();
    } finally {
      this.#active.delete(node);
    }
  }

  #valueNode({ node }: PlacedToken): Node {
    return this.#tree.membersOf(node).get('$value') ?? node;
  }

  #targetOf({ names, isPointer }: Reference): PlacedToken | undefined {
    return this.#index.get(tokenKey(isPointer && names.at(-1) === '$value' ? names.slice(0, -1) : names));
  }

  #typeOf(token: PlacedToken): string {
    const value = this.#valueNode(token);
    const step = (): string => {
      const own: unknown = this.#tree.membersOf(token.node).get('$type')?.value;
      if (typeof own === 'string') return own;
      const reference = referenceIn(value);
      const target = reference === undefined ? undefined : this.#targetOf(reference);
      if (reference !== undefined && target !== undefined) {
        return behind(reference, () => this.#typeOf(target));
      }
      if (token.groupType !== undefined) return token.groupType;
      throw new Misread(token.node, 'has no $type, and neither has a group it is in or a token it refers to');
    };
    return this.#within(token.node, step, value);
  }

  #valueAt(node: Node, type: string | undefined, shape = TYPES.get(type ?? '')): unknown {
    return this.#within(node, () => {
      const reference = referenceIn(node);
      if (reference !== undefined) return this.#follow(reference, type, shape);
      if (shape === undefined) throw new Misread(node, 'has a type that is not in the format');
      return shape(node, (...asked) => this.#valueAt(...asked));
    });
  }

  #follow(reference: Reference, type: string | undefined, shape: Shape | undefined): unknown {
    const { node, shown, isPointer, names } = reference;
    if (type === undefined && !isPointer) {
      throw new Misread(node, `refers to ${shown()} where only a value or a $ref can stand`);
    }
    const target = this.#targetOf(reference);
    if (target !== undefined) {
      if (type !== undefined) this.#checkType(reference, target, type);
      return behind(reference, () => this.#valueAt(this.#valueNode(target), type, shape));
    }
    const at = isPointer ? this.#tree.locate(names)?.layers[0] : undefined;
    if (at !== undefined) return behind(reference, () => this.#valueAt(at, type, shape));
    throw new Misread(node, `refers to ${shown()}, which is no token of this file`);
  }

  #checkType(reference: Reference, target: PlacedToken, type: string): void {
    const found = behind(reference, () => this.#typeOf(target));
    if (found === type) return;
    const problem = `refers to ${reference.shown()}, whose type is ${shownPath(found)} and not ${type}`;
    throw new Misread(reference.node, problem);
  }
}
