import { type Node, parseTree } from 'jsonc-parser';
import type { Unread } from '../inspect/finding.js';
import { entriesOf, valueAt } from '../inspect/json-nodes.js';
import { readStrictJson } from '../inspect/strict-json.js';
import { entryHash } from '../json-entries.js';
import { asLfText, toLf, withoutBom } from '../text.js';
import { isReserved } from './references.js';
import { IMPORT_RULES, type ImportRule } from './rules.js';
import { type Edit, edited, indentAt, separatorAfter, sliceOf } from './splice.js';
import { tokenKey } from './values.js';

type Names = readonly string[];

/** What an import would do to the token file; each path is the names on the way to a token. */
export interface ImportPlan {
  readonly ok: true;
  /** The token file after the import: the very same text when nothing changes. */
  readonly text: string;
  readonly added: readonly Names[];
  /** Tokens, and properties of groups, that hold something else after the import. */
  readonly changed: readonly Names[];
  /** Tokens of the file that the export does not hold; they stay. */
  readonly kept: readonly Names[];
  /** What is a token in one of the two and a group in the other; the file's stays. */
  readonly clashes: readonly Names[];
  /** Tokens of the export whose value a rule put in the format's form. */
  readonly rewritten: readonly Names[];
}

interface Types {
  /** The `$type` that holds in a group of the token file. */
  readonly ourType: unknown;
  /** The one that holds in the same group of the export. */
  readonly theirType: unknown;
}

interface Pair extends Types {
  readonly names: Names;
  readonly ours: Node;
  readonly theirs: Node;
}

/** A token, or whatever stands in its place, with the `$type` its groups give it. */
interface Leaf {
  readonly names: Names;
  readonly node: Node;
  readonly groupType: unknown;
}

function isGroup(node: Node): boolean {
  const keys = entriesOf(node).map(({ key }) => key);
  const isAlias = keys.includes('$ref') && keys.every(isReserved);
  return node.type === 'object' && !keys.includes('$value') && !isAlias;
}

function typeIn(node: Node, above: unknown): unknown {
  return valueAt(node, '$type')?.value ?? above;
}

function leavesOf(node: Node, names: Names, typeAbove?: unknown): Leaf[] {
  const groupType = typeIn(node, typeAbove);
  const children = isGroup(node) ? entriesOf(node).filter(({ key }) => !isReserved(key)) : [];
  if (children.length === 0) return names.length === 0 ? [] : [{ names, node, groupType }];
  return children.flatMap(({ key, value }) => leavesOf(value, [...names, key], groupType));
}

const namesIn = (node: Node, names: Names = []): Names[] => leavesOf(node, names).map((leaf) => leaf.names);

/** Whether an object has the type of the group it is in: it names none, and is no alias, which has its target's. */
function takesType(node: Node): boolean {
  const members = new Map(entriesOf(node).map(({ key, value }) => [key, value]));
  const value = members.get('$value');
  const isReference = typeof value?.value === 'string' && value.value.startsWith('{');
  const isAlias = isReference || valueAt(value, '$ref') !== undefined || members.has('$ref');
  return members.size > 0 && !members.has('$type') && !isAlias;
}

/** Merges the groups of an export into those of the token file, as edits of the file's text. */
class GroupMerge {
  readonly edits: Edit[] = [];
  readonly added: Names[] = [];
  readonly changed: Names[] = [];
  readonly clashes: Names[] = [];
  readonly #ourText: string;
  readonly #theirText: string;

  constructor(ourText: string, theirText: string) {
    this.#ourText = ourText;
    this.#theirText = theirText;
  }

  merge({ names, ours, theirs, ourType, theirType }: Pair): void {
    const mine = new Map(entriesOf(ours).map(({ key, value }) => [key, value]));
    const types = { ourType: typeIn(ours, ourType), theirType: typeIn(theirs, theirType) };
    // A group without members is replaced and not merged, so there is a last one.
    const last = ours.children?.at(-1) ?? ours;
    const separator = separatorAfter(this.#ourText, last);
    const indent = indentAt(this.#ourText, last.offset);
    const fresh: string[] = [];
    for (const { key, name, value } of entriesOf(theirs)) {
      const old = mine.get(key);
      const path = [...names, key];
      // The type of a group also holds for tokens a person wrote there, so an imported token brings its own instead.
      if (key === '$type') continue;
      if (old !== undefined) this.#replace({ names: path, ours: old, theirs: value, ...types });
      else {
        const text = `${sliceOf(this.#theirText, name, '')}: ${this.#textOf(key, value, indent, types)}`;
        fresh.push(separator + text);
        this.added.push(...(isReserved(key) ? [path] : namesIn(value, path)));
      }
    }
    const end = last.offset + last.length;
    if (fresh.length > 0) this.edits.push({ from: end, to: end, text: fresh.join('') });
  }

  #replace(pair: Pair): void {
    const { names, ours, theirs } = pair;
    const key = names.at(-1) ?? '';
    const isGroupHere = !isReserved(key) && isGroup(ours);
    if (!isReserved(key) && isGroup(ours) !== isGroup(theirs)) {
      this.clashes.push(names);
      return;
    }
    if (isGroupHere && entriesOf(ours).length > 0) {
      this.merge(pair);
      return;
    }
    const text = this.#textOf(key, theirs, indentAt(this.#ourText, ours.offset), pair);
    if (entryHash(parseTree(text) ?? theirs) === entryHash(ours)) return;
    if (isGroupHere) this.added.push(...namesIn(theirs, names));
    else this.changed.push(names);
    this.edits.push({ from: ours.offset, to: ours.offset + ours.length, text });
  }

  // The export's own text, with the type its groups give it there when the group it goes to gives it another.
  #textOf(key: string, node: Node, indent: string, { ourType, theirType }: Types): string {
    const text = sliceOf(this.#theirText, node, indent);
    if (isReserved(key) || theirType === undefined || theirType === ourType || !takesType(node)) return text;
    const type = JSON.stringify(theirType);
    return text.replace(/^\{(\s*)/, (_, space: string) => `{${space}"$type": ${type},${space || ' '}`);
  }
}

interface Rewritten {
  readonly text: string;
  readonly names: readonly Names[];
}

function withRules(text: string, root: Node, rules: readonly ImportRule[]): Rewritten {
  const names: Names[] = [];
  const edits = leavesOf(root, []).flatMap((leaf): Edit[] => {
    const value = valueAt(leaf.node, '$value');
    if (value === undefined) return [];
    const { offset: from, length } = value;
    const written: unknown = JSON.parse(text.slice(from, from + length));
    const found = rules
      .filter(({ type }) => type === leaf.groupType)
      .map(({ rewrite }) => rewrite(written))
      .find((form) => form !== undefined);
    if (found === undefined) return [];
    names.push(leaf.names);
    return [{ from, to: from + length, text: JSON.stringify(found) }];
  });
  return { text: edited(text, edits), names };
}

function merged(ourText: string, theirText: string, [ours, theirs]: readonly [Node, Node]): GroupMerge {
  const merge = new GroupMerge(ourText, theirText);
  merge.merge({ names: [], ours, theirs, ourType: undefined, theirType: undefined });
  return merge;
}

function withLineEndsOf(ours: string, text: string, edits: readonly Edit[]): string {
  if (edits.length === 0) return ours;
  return ours.includes('\r\n') ? text.replaceAll('\n', '\r\n') : text;
}

/** A file the import cannot read exactly, and which of the two it is. */
export interface ImportRefusal extends Unread {
  readonly side: 'ours' | 'theirs';
}

/**
 * Plans the import of a design tool's export into the token file, undefined when there is none yet (ADR-0022). Tokens
 * are matched by path: each one the export holds is added or replaced as it is written there, and none is removed.
 */
export function planImport(
  ours: string | undefined,
  theirs: string,
  rules: readonly ImportRule[] = IMPORT_RULES,
): ImportPlan | ImportRefusal {
  const exported = asLfText(withoutBom(theirs));
  const read = readStrictJson(exported);
  if (!read.ok) return { ...read, side: 'theirs' };
  const { text: theirText, names: rewritten } = withRules(exported, read.root, rules);
  const theirRoot = parseTree(theirText) ?? read.root;
  const ourText = toLf(withoutBom(ours ?? '{}'));
  const our = readStrictJson(ourText);
  if (!our.ok) return { ...our, side: 'ours' };
  const theirNames = namesIn(theirRoot);
  const none = { ok: true, changed: [], kept: [], clashes: [], rewritten } as const;
  if (entriesOf(our.root).length === 0) return { ...none, text: theirText, added: theirNames };
  const { added, changed, clashes, edits } = merged(ourText, theirText, [our.root, theirRoot]);
  const held = new Set(theirNames.map(tokenKey));
  const kept = namesIn(our.root).filter((names) => !held.has(tokenKey(names)));
  const text = edited(ourText, edits);
  return { ...none, text: withLineEndsOf(ours ?? '', text, edits), added, changed, kept, clashes };
}
