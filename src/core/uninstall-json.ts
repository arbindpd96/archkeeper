import { findNodeAtLocation, type Node } from 'jsonc-parser';
import { entryHash, findEntry, parseDocument, withoutNode } from './json-entries.js';
import { entryKey } from './json-keys.js';
import { HOOK_EVENTS } from './manifest-schema.js';
import type { Ownable, PathState } from './plan-types.js';
import { PERMISSION_LISTS } from './render-json.js';
import { BYTE_ORDER_MARK } from './text.js';
import {
  emptied,
  keeps,
  type Kept,
  outcome,
  removes,
  skips,
  type Uninstalled,
  UNINSTALL_REASONS as WHY,
  unreadable,
} from './uninstall-outcome.js';

/** One co-owned JSON file uninstall plans: the file as read, the entries the lock owns there, and how far it goes. */
export interface JsonUninstall {
  readonly path: string;
  readonly state: PathState | undefined;
  /** The lock's ownedKeys for the file: each owned key with the hash of the entry the kit wrote. */
  readonly lock: ReadonlyMap<string, string>;
  readonly ownable: Ownable;
  readonly force: boolean;
}

// Deepest first, so a list the run empties goes before the object that holds it.
const CONTAINERS: readonly (readonly string[])[] = [
  ...PERMISSION_LISTS.map((list) => ['permissions', list]),
  ...HOOK_EVENTS.map((event) => ['hooks', event]),
  ['permissions'],
  ['hooks'],
  ['mcpServers'],
];

/** What happens to one owned entry: removed, leaving `text`, or kept or skipped, with why. */
interface Fate {
  readonly act: (into: Uninstalled, at: Kept) => void;
  readonly reason: string;
  readonly text?: string;
}

function entryFate(job: JsonUninstall, text: string, [key, base]: readonly [string, string]): Fate {
  if (!job.ownable(job.path, key)) return { act: keeps, reason: WHY.left };
  const target = entryKey(key);
  const found = findEntry(parseDocument(job.path, text), target);
  if (found === undefined) return { act: skips, reason: WHY.gone };
  const changed = entryHash(found.node) !== base;
  if (changed && !job.force) return { act: keeps, reason: WHY.changed };
  const node = target.match === 'property' ? found.node.parent : found.node;
  const left = node === undefined ? undefined : withoutNode(text, node);
  if (left === undefined) return { act: keeps, reason: WHY.comment };
  return { act: removes, reason: changed ? WHY.forced : WHY.unchanged, text: left };
}

function childCount(node: Node | undefined): number {
  return node?.children?.length ?? 0;
}

// A container goes once the run has emptied it, so it held only kit entries, unless it holds a comment.
function withoutEmptied(job: JsonUninstall, text: string, original: Node): string {
  let result = text;
  for (const path of CONTAINERS) {
    const node = findNodeAtLocation(parseDocument(job.path, result), [...path]);
    const emptied = childCount(findNodeAtLocation(original, [...path])) > 0 && childCount(node) === 0;
    if (emptied && node?.parent !== undefined) result = withoutNode(result, node.parent) ?? result;
  }
  return result;
}

// A file left as an empty object with no comment goes, as does one the user emptied, but only where a module could
// own an entry: the lock is untrusted, so it names no user file to delete.
function emptiedFile(job: JsonUninstall, text: string): boolean {
  return text.replace(/\s/gu, '') === '{}' && [...job.lock.keys()].some((key) => job.ownable(job.path, key));
}

/**
 * Plans uninstall for a co-owned JSON file (#41, ADR-0014): each entry the lock owns goes while it is as the kit wrote
 * it, `$schema` included, or, with `force`, also when the user changed it; a user's entry under a kit key is never
 * owned, so never touched. Every comment stays, so an entry or container holding one stays too. A container the run
 * empties goes, and so does the file once it is an empty object with no comment. Malformed JSON throws MergeError.
 */
export function uninstallJson(job: JsonUninstall): Uninstalled {
  const into = outcome();
  const { state, path } = job;
  if (state?.kind !== 'file') {
    for (const key of job.lock.keys()) {
      unreadable(into, { path, entry: key }, state, job.ownable(path, key));
    }
    return into;
  }
  const bom = state.content.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK : '';
  const text = state.content.slice(bom.length);
  const original = parseDocument(path, text);
  let left = text;
  for (const owned of job.lock) {
    const fate = entryFate(job, left, owned);
    fate.act(into, { path, entry: owned[0], reason: fate.reason });
    left = fate.text ?? left;
  }
  if (left !== text) left = withoutEmptied(job, left, original);
  if (emptiedFile(job, left)) emptied(into, path);
  else if (left !== text) into.content = bom + left;
  return into;
}
