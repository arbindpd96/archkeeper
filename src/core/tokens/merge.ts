import { type Node, parseTree } from 'jsonc-parser';
import { entriesOf } from '../inspect/json-nodes.js';
import { entryHash } from '../json-entries.js';
import { keptBeside } from './keep.js';
import type { Work } from './misread.js';
import { isGroup, type Names, namesIn } from './outline.js';
import { isReserved } from './references.js';
import { type Edit, indentAt, separatorAfter, sliceOf, type Source } from './splice.js';
import { tokenKey } from './values.js';

interface Pair {
  readonly names: Names;
  readonly ours: Node;
  readonly theirs: Node;
}

/** The text of a token file and its root. */
export interface Written {
  readonly text: string;
  readonly root: Node;
}

/** Merges the groups of an export into those of the token file, as edits of the file's text. */
export class GroupMerge {
  readonly edits: Edit[] = [];
  readonly added: Names[] = [];
  readonly changed: Names[] = [];
  /** The types of groups that the export gives another one. */
  readonly keptTypes: Names[] = [];
  readonly clashes: Names[] = [];
  readonly #ours: Source;
  readonly #theirs: Source;
  readonly #types: ReadonlyMap<string, string>;

  /** Merges `theirs` into `ours`; the tokens in `types`, by their keys, get that `$type` written on them. */
  constructor(ours: Written, theirs: Written, types: ReadonlyMap<string, string>, work: Work) {
    this.#ours = { text: ours.text, work };
    this.#theirs = { text: theirs.text, work };
    this.#types = types;
    this.#merge({ names: [], ours: ours.root, theirs: theirs.root });
  }

  #merge({ names, ours, theirs }: Pair): void {
    const mine = new Map(entriesOf(ours).map(({ key, value }) => [key, value]));
    // A group without members is replaced and not merged, so there is a last one.
    const last = ours.children?.at(-1) ?? ours;
    const separator = separatorAfter(this.#ours.text, last);
    const indent = indentAt(this.#ours.text, last.offset);
    const fresh: string[] = [];
    for (const { key, name, value } of entriesOf(theirs)) {
      const old = mine.get(key);
      const path = [...names, key];
      // The type of a group also holds for tokens a person wrote there, so an imported token brings its own instead.
      if (key === '$type') {
        if (old !== undefined && old.value !== value.value) this.keptTypes.push(path);
      } else if (old !== undefined) {
        this.#replace({ names: path, ours: old, theirs: value });
      } else {
        const text = sliceOf(this.#theirs, value, indent, this.#typesIn(value, path));
        fresh.push(`${separator}${sliceOf(this.#theirs, name, '')}: ${text}`);
        this.added.push(...(isReserved(key) ? [path] : namesIn(value, path)));
      }
    }
    const end = last.offset + last.length;
    if (fresh.length > 0) this.edits.push({ from: end, to: end, text: fresh.join('') });
  }

  #replace(pair: Pair): void {
    const { names, ours, theirs } = pair;
    const key = names.at(-1) ?? '';
    if (isReserved(key) || !(isGroup(ours) || isGroup(theirs))) this.#replaceValue(key, pair);
    else if (isGroup(ours) !== isGroup(theirs)) this.clashes.push(names);
    else if (entriesOf(ours).length > 0) this.#merge(pair);
    else this.#replaceValue(key, pair);
  }

  /** Puts a token, a property or a whole group in the place of ours, unless ours says the same or holds another token. */
  #replaceValue(key: string, { names, ours, theirs }: Pair): void {
    const beside = keptBeside(key, { ...this.#ours, node: ours }, { ...this.#theirs, node: theirs });
    const indent = indentAt(this.#ours.text, ours.offset);
    const text = sliceOf(this.#theirs, theirs, indent, [...this.#typesIn(theirs, names), ...beside]);
    if (entryHash(parseTree(text) ?? theirs) === entryHash(ours)) return;
    // A token holds no other one, but a person may have written one there, and it would go with the old value.
    if (!isReserved(key) && entriesOf(ours).some((entry) => !isReserved(entry.key))) {
      this.clashes.push(names);
      return;
    }
    if (!isReserved(key) && isGroup(ours)) this.added.push(...namesIn(theirs, names));
    else this.changed.push(names);
    this.edits.push({ from: ours.offset, to: ours.offset + ours.length, text });
  }

  /** Writes the types that tokens in a node of the export need here. */
  #typesIn(node: Node, names: Names): Edit[] {
    if (this.#types.size === 0) return [];
    if (isGroup(node)) {
      const children = entriesOf(node).filter(({ key }) => !isReserved(key));
      return children.flatMap(({ key, value }) => this.#typesIn(value, [...names, key]));
    }
    const type = this.#types.get(tokenKey(names));
    const [first] = node.children ?? [];
    if (type === undefined || first === undefined) return [];
    const space = this.#theirs.text.slice(node.offset + 1, first.offset);
    const text = `"$type": ${JSON.stringify(type)},${space || ' '}`;
    return [{ from: first.offset, to: first.offset, text }];
  }
}
