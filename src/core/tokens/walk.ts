import type { Node } from 'jsonc-parser';
import { shownPath } from '../inspect/shown.js';
import { MAX_NESTING } from '../json.js';
import type { Place, TokenTree } from './groups.js';
import { TooMuch } from './misread.js';
import { isReserved } from './references.js';
import type { PlacedToken } from './values.js';

/** Takes what is wrong at a path of the file, seen at a node; a warning keeps no token from passing. */
export type Report = (names: readonly string[], node: Node, problem: string, isWarning?: boolean) => void;

const isText = (value: unknown): boolean => typeof value === 'string';

/** The properties tokens and groups share, with what each must be. */
const PROPERTIES: ReadonlyMap<string, readonly [needed: string, accepts: (node: Node) => boolean]> = new Map([
  ['$type', ['a string', ({ value }) => isText(value)]],
  ['$description', ['a string', ({ value }) => isText(value)]],
  ['$deprecated', ['true, false or a string', ({ value }) => isText(value) || typeof value === 'boolean']],
  ['$extensions', ['an object', ({ type }) => type === 'object']],
]);
const SOURCES = ['$value', '$extends', '$ref'];

/** How many characters a path takes, with a dot after each name. */
export function pathLength(names: readonly string[]): number {
  return names.reduce((sum, name) => sum + name.length + 1, 0);
}

/** Visits every token below the root, those a group inherits included, and reports what is wrong with the groups. */
export class TokenWalk {
  readonly tokens: PlacedToken[] = [];
  readonly #tree: TokenTree;
  readonly #report: Report;
  /** The groups around the one being visited, with their paths; one that comes again inside itself has no end. */
  readonly #above = new Map<Node, readonly string[]>();
  readonly #checked = new Set<Node>();

  constructor(tree: TokenTree, report: Report) {
    this.#tree = tree;
    this.#report = report;
    this.#visitGroup(tree.root, [], undefined);
  }

  #visitGroup(place: Place, names: readonly string[], typeAbove: string | undefined): void {
    const [node] = place.layers;
    if (names.length > MAX_NESTING) throw new TooMuch('its groups extend each other too deep.');
    const same = this.#above.get(node);
    if (same !== undefined) {
      this.#report(same, node, 'extends a group that it is in itself');
      return;
    }
    const layers = place.layers.map((layer) => this.#tree.membersOf(layer));
    this.#tree.spend(layers.reduce((sum, { size }) => sum + size, layers.length));
    const members = new Set(layers.flatMap((layer) => [...layer.keys()]));
    const children = [...members].filter((name) => !isReserved(name));
    this.#checkGroup(place, names, children.length === 0 && members.has('$type'));
    const groupType = this.#typeOf(place) ?? typeAbove;
    this.#above.set(node, names);
    for (const name of children) {
      const child = this.#tree.childOf(place, name);
      if (child !== undefined) this.#visitChild(child, [...names, name], groupType);
    }
    this.#above.delete(node);
  }

  #visitChild(place: Place, names: readonly string[], groupType: string | undefined): void {
    const [node] = place.layers;
    const name = names.at(-1) ?? '';
    this.#tree.spend(pathLength(names) + this.#tree.membersOf(node).size);
    if (/[{}.]/.test(name)) {
      this.#report(names, node, 'has a name with a dot or a brace, which no reference can write');
    } else if (place.kind === 'other') this.#report(names, node, 'is neither a token nor a group');
    else if (place.kind === 'token') {
      this.tokens.push({ names, node, groupType });
      this.#checkProperties(node, names);
      this.#checkMembers(node, names);
    } else if (name === '$root') this.#report(names, node, 'is a $root without a $value');
    else this.#visitGroup(place, names, groupType);
  }

  #typeOf({ layers }: Place): string | undefined {
    const types = layers.map((layer): unknown => this.#tree.membersOf(layer).get('$type')?.value);
    return types.find((type) => typeof type === 'string');
  }

  // A group others inherit is visited once for each of them, and told about once.
  #checkGroup({ layers: [node], problem }: Place, names: readonly string[], isUnfinished: boolean): void {
    if (this.#checked.has(node)) return;
    this.#checked.add(node);
    this.#checkProperties(node, names);
    if (problem !== undefined) this.#report(names, problem.node, problem.message);
    else if (isUnfinished) this.#report(names, node, 'has a $type but no $value and no tokens', true);
  }

  #checkProperties(node: Node, names: readonly string[]): void {
    const members = this.#tree.membersOf(node);
    const sources = SOURCES.filter((name) => members.has(name));
    if (sources.length > 1) this.#report(names, node, `holds both ${sources.join(' and ')}`);
    for (const [name, value] of members) {
      const property = PROPERTIES.get(name);
      if (property?.[1](value) === false) this.#report(names, value, `needs ${property[0]} in ${name}`);
      if (property === undefined && isReserved(name) && !SOURCES.includes(name)) {
        this.#report(
          names,
          value,
          `has the property ${shownPath(name)}, which the format does not have`,
          true,
        );
      }
    }
  }

  #checkMembers(node: Node, names: readonly string[]): void {
    for (const [name, value] of this.#tree.membersOf(node)) {
      if (isReserved(name)) continue;
      this.#report(names, value, `has a value and holds ${shownPath(name)}: a token holds no other`);
    }
  }
}
