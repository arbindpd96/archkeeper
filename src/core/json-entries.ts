import {
  applyEdits,
  findNodeAtLocation,
  type FormattingOptions,
  type JSONPath,
  modify,
  type Node,
  type ParseError,
  parseTree,
  visit,
} from 'jsonc-parser';
import { MergeError } from './errors.js';
import { contentHash } from './hash.js';
import { lineAndColumn, parseErrorWords } from './json.js';
import type { EntryKey } from './json-keys.js';
import { hookArgument } from './render-json.js';
import { compareText, quoted } from './text.js';

/** A kit-owned entry found in a JSON document: its JSON path for edits and its syntax node. */
export interface FoundEntry {
  readonly path: JSONPath;
  readonly node: Node;
  /** Several list items match a hook key and none hashes to the lock's base, so none is surely the kit's. */
  readonly ambiguous?: true;
}

const LENIENT = { allowTrailingComma: true, disallowComments: false, allowEmptyContent: false };

function repeatedName(object: Node): Node | undefined {
  const names = new Set<unknown>();
  for (const property of object.children ?? []) {
    const [name] = property.children ?? [];
    if (names.has(name?.value)) return name;
    names.add(name?.value);
  }
  return undefined;
}

function duplicateKey(node: Node): Node | undefined {
  const repeated = node.type === 'object' ? repeatedName(node) : undefined;
  if (repeated !== undefined) return repeated;
  for (const child of node.children ?? []) {
    const found = duplicateKey(child);
    if (found !== undefined) return found;
  }
  return undefined;
}

// JSON.parse, and so Claude Code, keeps the last of two equal keys, but jsonc-parser finds the first: the kit
// would edit an object nobody reads, such as a dead `permissions`, and report its rules as in place.
function refuseDuplicateKeys(path: string, text: string, root: Node): void {
  const repeated = duplicateKey(root);
  if (repeated === undefined) return;
  throw new MergeError({
    file: path,
    location: lineAndColumn(text, repeated.offset),
    problem: `holds the key ${quoted(String(repeated.value))} twice in one object, and JSON readers use only the last one`,
    hint: 'merge the two into one key and run again; the kit wrote nothing',
  });
}

/**
 * Parses a co-owned JSON file, comments and trailing commas allowed, and returns its root object. Malformed JSON,
 * a root that is not an object, or a key repeated in one object throws MergeError naming the file, line and
 * column, before any write.
 */
export function parseDocument(path: string, text: string): Node {
  const errors: ParseError[] = [];
  const root = parseTree(text, errors, LENIENT);
  const [first] = errors;
  if (first === undefined && root?.type === 'object') {
    refuseDuplicateKeys(path, text, root);
    return root;
  }
  const problem =
    first === undefined ? 'must hold a JSON object' : `is not valid JSON (${parseErrorWords(first.error)})`;
  throw new MergeError({
    file: path,
    location: lineAndColumn(text, first === undefined ? 0 : first.offset),
    problem,
    hint: 'fix the JSON at that spot and run again; the kit wrote nothing',
  });
}

function hookArgs(group: Node): string[] {
  const handlers = findNodeAtLocation(group, ['hooks']);
  if (handlers?.type !== 'array') return [];
  return (handlers.children ?? []).flatMap((handler) => {
    const args = findNodeAtLocation(handler, ['args']);
    return args?.type === 'array' ? (args.children ?? []).map((arg) => String(arg.value)) : [];
  });
}

function matches(node: Node, key: EntryKey): boolean {
  if (key.match === 'string') return node.type === 'string' && node.value === key.id;
  return node.type === 'object' && hookArgs(node).includes(hookArgument(key.id));
}

function propertyEntry(container: Node | undefined, key: EntryKey): FoundEntry | undefined {
  if (container?.type !== 'object') return undefined;
  const property = container.children?.find((child) => child.children?.[0]?.value === key.id);
  const value = property?.children?.[1];
  return value === undefined ? undefined : { path: [...key.container, key.id], node: value };
}

// A user's own group may run a kit bundle too, so the item that still hashes to the kit's `base` comes first; when
// several match and none does, the first is marked ambiguous, since it may be the user's.
function itemEntry(container: Node | undefined, key: EntryKey, base?: string): FoundEntry | undefined {
  if (container?.type !== 'array') return undefined;
  const children = container.children ?? [];
  const matching = children.flatMap((node, index) => (matches(node, key) ? [{ node, index }] : []));
  const kit = matching.find(({ node }) => entryHash(node) === base);
  const found = kit ?? matching[0];
  if (found === undefined) return undefined;
  const ambiguous = base !== undefined && kit === undefined && matching.length > 1;
  return {
    path: [...key.container, found.index],
    node: found.node,
    ...(ambiguous ? { ambiguous: true } : {}),
  };
}

/**
 * Finds the entry an owned key names in a parsed document, or returns undefined when it has none. Of a list's
 * items that match a hook key, the one whose hash is `base`, the lock's, wins over the first; when several match
 * and none hashes to `base`, the first comes back `ambiguous`, and update and uninstall keep it as it is.
 */
export function findEntry(root: Node, key: EntryKey, base?: string): FoundEntry | undefined {
  const container = findNodeAtLocation(root, [...key.container]);
  return key.match === 'property' ? propertyEntry(container, key) : itemEntry(container, key, base);
}

/**
 * Says where an entry for `key` cannot go, or returns undefined: every container on its path must be an object,
 * or absent, and the last one a list (rules and hooks) or an object (servers and `$schema`).
 */
export function containerProblem(
  root: Node,
  key: EntryKey,
): { location: number; problem: string } | undefined {
  for (let depth = 1; depth <= key.container.length; depth += 1) {
    const path = key.container.slice(0, depth);
    const node = findNodeAtLocation(root, path);
    if (node === undefined) return undefined;
    const wanted = depth === key.container.length && key.match !== 'property' ? 'array' : 'object';
    if (node.type !== wanted) {
      return {
        location: node.offset,
        problem: `${path.join('.')} is not ${wanted === 'array' ? 'a list' : 'an object'}`,
      };
    }
  }
  return undefined;
}

// Key order and formatting do not count as a change, so an entry is hashed in a canonical form.
function canonical(node: Node): string {
  if (node.type === 'array') return `[${(node.children ?? []).map(canonical).join(',')}]`;
  if (node.type !== 'object') return JSON.stringify(node.value);
  const properties = (node.children ?? []).map((property) => {
    const [name, value] = property.children ?? [];
    return `${JSON.stringify(name?.value)}:${value === undefined ? 'null' : canonical(value)}`;
  });
  return `{${properties.sort(compareText).join(',')}}`;
}

/** The hash of an entry as the lock's ownedKeys record it: sha256 of its canonical JSON. */
export function entryHash(node: Node): string {
  return contentHash(canonical(node));
}

/** The value of an entry, read with JSON.parse so a `__proto__` key stays plain data. */
export function entryValue(text: string, node: Node): unknown {
  return JSON.parse(text.slice(node.offset, node.offset + node.length));
}

/** The indentation and line ending a document already uses, so edits match the user's formatting. */
export function formattingOf(text: string): FormattingOptions {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const indent = /^([ \t]+)\S/m.exec(text)?.[1] ?? '  ';
  return indent.startsWith('\t')
    ? { insertSpaces: false, tabSize: 1, eol }
    : { insertSpaces: true, tabSize: indent.length, eol };
}

/**
 * Sets the value at `path` through jsonc-parser, keeping comments and formatting. A removal goes through
 * {@link removeEntry} instead, since jsonc-parser's removal takes the comments beside the entry with it.
 */
export function editDocument(text: string, path: JSONPath, value: unknown, first = false): string {
  const options = { formattingOptions: formattingOf(text), ...(first ? { getInsertionIndex: () => 0 } : {}) };
  return applyEdits(text, modify(text, path, value, options));
}

type Range = readonly [from: number, to: number];

function commentRanges(text: string): Range[] {
  const comments: Range[] = [];
  const onComment = (offset: number, length: number): void => {
    comments.push([offset, offset + length]);
  };
  visit(text, { onComment }, LENIENT);
  return comments;
}

/** A document's comments, as ranges and indexed by where each starts and ends, so a step over one is a lookup. */
interface Comments {
  readonly ranges: readonly Range[];
  readonly ends: ReadonlyMap<number, number>;
  readonly starts: ReadonlyMap<number, number>;
}

function commentsOf(text: string): Comments {
  const ranges = commentRanges(text);
  return {
    ranges,
    ends: new Map(ranges.map(([from, to]) => [from, to])),
    starts: new Map(ranges.map(([from, to]) => [to, from])),
  };
}

function holdsComment(comments: Comments, [from, to]: Range): boolean {
  return comments.ranges.some(([start]) => start >= from && start < to);
}

// The offset of the first character at or after `at` that is neither white space nor part of a comment.
function solidAfter(text: string, comments: Comments, at: number): number {
  let index = at;
  while (index < text.length) {
    const end = comments.ends.get(index);
    if (end !== undefined) index = end;
    else if (/\s/u.test(text.charAt(index))) index += 1;
    else return index;
  }
  return index;
}

// The offset of the last character before `at` that is neither white space nor part of a comment, or -1.
function solidBefore(text: string, comments: Comments, at: number): number {
  let index = at - 1;
  while (index >= 0) {
    const start = comments.starts.get(index + 1);
    if (start !== undefined) index = start - 1;
    else if (/\s/u.test(text.charAt(index))) index -= 1;
    else return index;
  }
  return index;
}

// The range widened to its whole lines, line break included, when nothing but white space shares them.
function lineRange(text: string, [from, to]: Range): Range {
  const start = text.lastIndexOf('\n', from - 1) + 1;
  const newline = text.indexOf('\n', to);
  const end = newline === -1 ? text.length : newline + 1;
  const alone = text.slice(start, from).trim() === '' && text.slice(to, end).trim() === '';
  return alone ? [start, end] : [from, to];
}

// The entry and the one comma that separates it, the comma apart from it when a comment sits between the two.
function removedRanges(text: string, node: Node): Range[] | undefined {
  const comments = commentsOf(text);
  const own: Range = [node.offset, node.offset + node.length];
  if (holdsComment(comments, own)) return undefined;
  const after = solidAfter(text, comments, own[1]);
  if (text.charAt(after) === ',') {
    if (holdsComment(comments, [own[1], after])) return [[after, after + 1], lineRange(text, own)];
    const end = after + 1 + (/^[ \t]*/.exec(text.slice(after + 1))?.[0].length ?? 0);
    return [lineRange(text, [own[0], end])];
  }
  const before = solidBefore(text, comments, own[0]);
  if (text.charAt(before) !== ',') return [lineRange(text, own)];
  if (holdsComment(comments, [before, own[0]])) return [lineRange(text, own), [before, before + 1]];
  return [[before, own[1]]];
}

/**
 * The text without one entry, an object's property or a list's item, and the one comma that separates it from the
 * next or the previous: every comment stays, a line left holding only white space goes, and nothing else is
 * reformatted, unlike jsonc-parser's own removal, which takes the comments between two entries with it (#41).
 * Undefined when the entry holds a comment itself.
 */
export function withoutNode(text: string, node: Node): string | undefined {
  const ranges = removedRanges(text, node);
  if (ranges === undefined) return undefined;
  return [...ranges]
    .sort(([left], [right]) => right - left)
    .reduce((result, [from, to]) => result.slice(0, from) + result.slice(to), text);
}

/**
 * The text without the entry {@link findEntry} found for `key`, an object's property or a list's item, through
 * {@link withoutNode}, so every comment beside it stays. Undefined when the entry holds a comment itself.
 */
export function removeEntry(text: string, found: FoundEntry, key: EntryKey): string | undefined {
  const node = key.match === 'property' ? found.node.parent : found.node;
  return node === undefined ? undefined : withoutNode(text, node);
}
