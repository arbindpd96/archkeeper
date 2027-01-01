import type { Node } from 'jsonc-parser';

/** One key of a JSON object of the folder. */
export interface JsonEntry {
  readonly key: string;
  readonly name: Node;
  readonly value: Node;
}

/** The keys of an object in their order; none for any other value. */
export function entriesOf(node: Node | undefined): JsonEntry[] {
  if (node?.type !== 'object') return [];
  return (node.children ?? []).flatMap(({ children: [name, value] = [] }) =>
    name === undefined || value === undefined ? [] : [{ key: String(name.value), name, value }],
  );
}

/** The values of an object by key, the last one for a key that stands twice; none for any other value. */
export function membersIn(node: Node | undefined): ReadonlyMap<string, Node> {
  return new Map(entriesOf(node).map(({ key, value }) => [key, value]));
}

/** The items of a list; none for any other value. */
export function itemsOf(node: Node | undefined): readonly Node[] {
  return node?.type === 'array' ? (node.children ?? []) : [];
}

/** The items of a list, or a single value as the only item. */
export function eachOf(node: Node | undefined): readonly Node[] {
  return node === undefined || node.type === 'array' ? itemsOf(node) : [node];
}

/** The value of one key of an object. */
export function valueAt(node: Node | undefined, key: string): Node | undefined {
  return entriesOf(node).find((entry) => entry.key === key)?.value;
}

/** A value as words: a list with commas, an object as `key: value`. */
export function wordsOf(node: Node | undefined): string {
  if (node?.type === 'array') return itemsOf(node).map(wordsOf).join(', ');
  if (node?.type === 'object') {
    return entriesOf(node)
      .map(({ key, value }) => `${key}: ${wordsOf(value)}`)
      .join(', ');
  }
  return String(node?.value ?? '');
}
