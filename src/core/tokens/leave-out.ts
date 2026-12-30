import type { Node } from 'jsonc-parser';
import { MAX_CHAIN, type Work } from './misread.js';
import { isGroup, type Names, type Outline } from './outline.js';
import { isReserved, targetNames } from './references.js';
import { type Edit, edited } from './splice.js';
import { tokenKey } from './values.js';
import { pathLength } from './walk.js';

/** The properties by which a group takes in another one. */
const LINKS: readonly string[] = ['$extends', '$ref'];

/** How many paths the search for a cause looks at. */
const MAX_REACHED = 200;

/** The longest path a value is followed to. Groups that extend themselves lead to ever longer ones, at a growing cost. */
const MAX_DEPTH = 20;

interface Link {
  readonly text: string;
  readonly target: Names;
  /** What to leave out so that the link goes: the property, or the whole object when it is nothing else. */
  readonly holder: Names;
}

function linkAt(file: Outline, names: Names): Link | undefined {
  const holder = file.at(names);
  if (holder === undefined) return undefined;
  for (const key of LINKS) {
    const node = file.membersOf(holder).get(key);
    if (node?.type !== 'string') continue;
    const text = String(node.value);
    return { text, target: targetNames(node), holder: file.isGroup(holder) ? [...names, key] : names };
  }
  return undefined;
}

/** The paths of the tokens that a value refers to. */
function targetsIn(node: Node | undefined, work: Work): Names[] {
  if (node === undefined) return [];
  work.spend();
  const names = node.type === 'string' ? targetNames(node) : [];
  const inside = (node.children ?? []).flatMap((child) => targetsIn(child, work));
  return [...(names.length === 0 ? [] : [names]), ...inside];
}

/** What it takes to follow a path: its text, and at each depth a look at every name before it. */
function costOf(names: Names): number {
  return pathLength(names) + 8 * names.length ** 2;
}

interface Origins {
  /** The links on the way to a path, its own included, that only the export has. */
  readonly links: readonly Names[];
  /** Where all links on the way lead: the paths the token may be inherited from. */
  readonly inherited: readonly Names[];
}

function originsOf(names: Names, [ours, theirs]: readonly [Outline, Outline]): Origins {
  const found = [...names.keys(), names.length].map((depth) => {
    const above = names.slice(0, depth);
    return { mine: linkAt(ours, above), other: linkAt(theirs, above), rest: names.slice(depth) };
  });
  return {
    links: found.flatMap(({ mine, other }) =>
      other === undefined || other.text === mine?.text ? [] : [other.holder],
    ),
    inherited: found.flatMap(({ mine, other, rest }) =>
      [mine, other].flatMap((link) => (link === undefined ? [] : [[...link.target, ...rest]])),
    ),
  };
}

/**
 * Finds what an export brings that gives the token at a path its meaning: the token itself, else what a group on the
 * way extends only in the export, else the same for what the token inherits from or refers to.
 */
export function causesOf(names: Names, files: readonly [Outline, Outline], work: Work): Names[] {
  const causes: Names[] = [];
  const types: Names[] = [];
  const groups: Names[] = [];
  const reached = new Map([[tokenKey(names), names]]);
  work.spend(costOf(names));
  // The nearest paths come first: a group that extends one inside itself leads to ever longer ones, without an end.
  for (const path of reached.values()) {
    const { found, next } = stepFrom(path, files, work);
    causes.push(...found);
    types.push(...newTypesOn(path, files));
    // A `$ref` that led nowhere makes a token, and one to a group makes a group.
    if (files[0].at(path) === undefined && files[1].at(path) !== undefined) groups.push(path);
    for (const target of next) work.spend(costOf(target));
    if (causes.length > 0) continue;
    for (const target of next) {
      if (target.length > 0 && reached.size < MAX_REACHED) reached.set(tokenKey(target), target);
    }
  }
  return [causes, types, groups].find((found) => found.length > 0) ?? [];
}

/** The types of the groups on the way to a path that only the export has members in, so that they come along. */
function newTypesOn(names: Names, [ours, theirs]: readonly [Outline, Outline]): Names[] {
  const groups = names.map((_, index) => names.slice(0, index + 1));
  return groups.flatMap((group) => {
    const mine = ours.at(group);
    const isNew = mine === undefined || ours.membersOf(mine).size === 0;
    const type = [...group, '$type'];
    return isNew && theirs.at(type) !== undefined ? [type] : [];
  });
}

function stepFrom(
  names: Names,
  files: readonly [Outline, Outline],
  work: Work,
): Record<'found' | 'next', readonly Names[]> {
  const [ours, theirs] = files;
  // A token on the way hides the group that the file inherits there, with all its tokens.
  const token = theirs.tokenOn(names);
  if (token !== undefined) return { found: [token], next: [] };
  const { links, inherited } = originsOf(names, files);
  if (links.length > 0) return { found: links, next: [] };
  return { found: [], next: [...inherited, ...targetsOf(names, ours, work)] };
}

/** The paths that the value of the token at a path refers to. */
function targetsOf(names: Names, file: Outline, work: Work): Names[] {
  const node = file.at(names);
  return targetsIn(node === undefined ? undefined : file.membersOf(node).get('$value'), work);
}

/** The path of a token and, nearest first, those it takes its value from by references and groups that extend others. */
export function sourcesOf(names: Names, file: Outline, work: Work): Names[] {
  const reached = new Map([[tokenKey(names), names]]);
  work.spend(costOf(names));
  for (const path of reached.values()) {
    for (const target of [...originsOf(path, [file, file]).inherited, ...targetsOf(path, file, work)]) {
      work.spend(costOf(target));
      const isNear = target.length <= MAX_DEPTH && reached.size < MAX_CHAIN;
      if (target.length > 0 && isNear) reached.set(tokenKey(target), target);
    }
  }
  return [...reached.values()];
}

interface Rest {
  readonly cuts: readonly Edit[];
  /** Whether the cuts leave nothing that a group is for. */
  readonly isEmpty: boolean;
}

// A cut takes the comma before it along, or the one after it as long as no member is kept yet.
function cutAt(members: readonly Node[], index: number, keptOne: boolean): Edit {
  const [before, member, after] = [members[index - 1], members[index], members[index + 1]];
  const from = member?.offset ?? 0;
  const end = from + (member?.length ?? 0);
  if (keptOne && before !== undefined) return { from: before.offset + before.length, to: end, text: '' };
  return { from, to: after?.offset ?? end, text: '' };
}

function restOf(node: Node, names: Names, out: ReadonlySet<string>): Rest {
  const cuts: Edit[] = [];
  const members = node.children ?? [];
  const keptKeys: string[] = [];
  for (const [index, { children: [name, value] = [] }] of members.entries()) {
    const key = String(name?.value);
    const inner = memberRest(key, value, [...names, key], out);
    if (inner.isEmpty) cuts.push(cutAt(members, index, keptKeys.length > 0));
    else {
      cuts.push(...inner.cuts);
      keptKeys.push(key);
    }
  }
  const isEmpty = cuts.length > 0 && keptKeys.every((key) => isReserved(key) && !LINKS.includes(key));
  return { cuts, isEmpty };
}

function memberRest(key: string, value: Node | undefined, names: Names, out: ReadonlySet<string>): Rest {
  if (out.has(tokenKey(names))) return { cuts: [], isEmpty: true };
  if (value === undefined || isReserved(key) || !isGroup(value)) return { cuts: [], isEmpty: false };
  return restOf(value, names, out);
}

/** The text of a token file without the members at some paths, and without the groups that leaves empty. */
export function without(text: string, root: Node, out: ReadonlySet<string>): string {
  return out.size === 0 ? text : edited(text, restOf(root, [], out).cuts);
}
