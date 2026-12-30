import type { Node } from 'jsonc-parser';
import { entriesOf } from '../inspect/json-nodes.js';
import { CIRCLE, MAX_CHAIN, MAX_STEPS, MAX_WORK, Misread, mustBeShort, TooMuch } from './misread.js';
import { isReserved, referenceAt } from './references.js';

type Members = ReadonlyMap<string, Node>;

/** What stands at a path once every group has what it extends. */
export interface Place {
  readonly kind: 'token' | 'group' | 'other';
  /** Its own object, then for a group those it extends, the nearest first. */
  readonly layers: readonly [Node, ...Node[]];
  /** Why what a group extends could not be found. */
  readonly problem?: Misread;
}

const NO_MEMBERS: Members = new Map();

/** The groups and tokens of one token file, looked up by name. */
export class TokenTree {
  readonly root: Place;
  readonly #members = new Map<Node, Members>();
  readonly #places = new Map<Node, Place>();
  readonly #open = new Set<Node>();
  #steps = 0;
  #work = 0;

  constructor(root: Node) {
    this.root = { kind: 'group', layers: [root] };
  }

  /** Counts one step and what it goes through, and throws {@link TooMuch} when the file takes too much. */
  spend(work = 0): void {
    this.#steps += 1;
    this.#work += work;
    if (this.#steps > MAX_STEPS || this.#work > MAX_WORK) {
      throw new TooMuch('its groups and references stand for more than the kit reads.');
    }
  }

  /** The members of an object by name; none for any other value. */
  membersOf(node: Node): Members {
    if (node.type !== 'object') return NO_MEMBERS;
    const known = this.#members.get(node);
    if (known !== undefined) return known;
    const members = new Map(entriesOf(node).map(({ key, value }) => [key, value]));
    for (const name of members.keys()) mustBeShort(name);
    mustBeShort(String(members.get('$type')?.value));
    this.#members.set(node, members);
    return members;
  }

  /** What the names lead to from the root, through what groups inherit. */
  locate(names: readonly string[]): Place | undefined {
    let place: Place | undefined = this.root;
    for (const name of names) place = place === undefined ? undefined : this.childOf(place, name);
    return place;
  }

  /** The member of a group with that name, its own before an inherited one, or the item of a list. */
  childOf({ layers }: Place, name: string): Place | undefined {
    const [own] = layers;
    if (own.type === 'array') {
      const item = /^(?:0|[1-9]\d*)$/.test(name) ? own.children?.[Number(name)] : undefined;
      return item === undefined ? undefined : this.#placeOf(item);
    }
    this.spend(layers.length);
    const [first, ...rest] = layers
      .flatMap((layer) => this.membersOf(layer).get(name) ?? [])
      .map((node) => this.#placeOf(node));
    if (first?.kind !== 'group' || rest.length === 0) return first;
    const inherited = rest.filter(({ kind }) => kind === 'group').flatMap((place) => place.layers);
    return { ...first, layers: [first.layers[0], ...new Set([...first.layers.slice(1), ...inherited])] };
  }

  #placeOf(node: Node): Place {
    this.spend();
    const known = this.#places.get(node);
    if (known !== undefined) return known;
    const place = this.#newPlace(node);
    this.#places.set(node, place);
    return place;
  }

  #newPlace(node: Node): Place {
    const own = this.membersOf(node);
    if (node.type !== 'object') return { kind: 'other', layers: [node] };
    if (own.has('$value')) return { kind: 'token', layers: [node] };
    const extension = own.get('$extends') ?? own.get('$ref');
    if (extension === undefined) return { kind: 'group', layers: [node] };
    try {
      return { kind: 'group', layers: [node, ...this.#extended(node, extension)] };
    } catch (error) {
      if (!(error instanceof Misread)) throw error;
      // A `$ref` that leads to no group makes an object without members of its own a token.
      const isAlias = !error.circular && !own.has('$extends') && [...own.keys()].every(isReserved);
      if (isAlias) return { kind: 'token', layers: [node] };
      return {
        kind: 'group',
        layers: [node],
        problem: new Misread(extension, error.message, error.circular),
      };
    }
  }

  #extended(node: Node, extension: Node): readonly Node[] {
    if (this.#open.has(node) || this.#open.size >= MAX_CHAIN) throw new Misread(node, CIRCLE, true);
    this.#open.add(node);
    try {
      const { names, shown } = referenceAt(extension, this.membersOf(node).has('$extends'));
      const target = this.locate(names);
      if (target?.problem !== undefined) throw target.problem;
      if (target?.kind === 'group' && !names.some(isReserved)) return target.layers;
      throw new Misread(node, `extends ${shown()}, which is no group of this file`);
    } finally {
      this.#open.delete(node);
    }
  }
}
