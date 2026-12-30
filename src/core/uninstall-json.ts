import { sharedGroup, withoutKitHandlers } from './hook-group.js';
import { isEmptyObject, withoutEmptied } from './json-emptied.js';
import { entryHash, findEntry, type FoundEntry, parseDocument, removeEntry } from './json-entries.js';
import { type EntryKey, entryKey } from './json-keys.js';
import type { Ownable, PathState } from './plan-types.js';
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

/** What happens to one owned entry: removed, leaving `text`, or kept or skipped, with why. */
interface Fate {
  readonly act: (into: Uninstalled, at: Kept) => void;
  readonly reason: string;
  readonly text?: string;
}

// The hash of the kit's part of an entry and the text without that part, a hook of the user's in its group left out.
function kitPart(text: string, found: FoundEntry, key: EntryKey): { hash: string; left: string | undefined } {
  const shared = sharedGroup(found.node, key);
  if (shared === undefined) return { hash: entryHash(found.node), left: removeEntry(text, found, key) };
  return { hash: entryHash(shared.kitOnly), left: withoutKitHandlers(text, shared) };
}

function entryFate(job: JsonUninstall, text: string, [key, base]: readonly [string, string]): Fate {
  if (!job.ownable(job.path, key)) return { act: keeps, reason: WHY.left };
  const target = entryKey(key);
  const found = findEntry(parseDocument(job.path, text), target, base);
  if (found === undefined) return { act: skips, reason: WHY.gone };
  if (found.ambiguous === true) return { act: keeps, reason: WHY.ambiguous };
  const { hash, left } = kitPart(text, found, target);
  const changed = hash !== base;
  if (changed && !job.force) return { act: keeps, reason: WHY.changed };
  if (left === undefined) return { act: keeps, reason: WHY.comment };
  return { act: removes, reason: changed ? WHY.forced : WHY.unchanged, text: left };
}

// A file left as an empty object with no comment goes, as does one the user emptied, but only where a module could
// own an entry: the lock is untrusted, so it names no user file to delete.
function emptiedFile(job: JsonUninstall, text: string): boolean {
  return isEmptyObject(text) && [...job.lock.keys()].some((key) => job.ownable(job.path, key));
}

/**
 * Plans uninstall for a co-owned JSON file (#41, ADR-0014): each entry the lock owns goes while it is as the kit wrote
 * it, `$schema` included, or, with `force`, also when the user changed it; a user's entry under a kit key is never
 * owned, so never touched, and a hook of theirs in a kit hook's group stays there. Every comment stays, so an entry or
 * container holding one stays too. A container the run empties goes, and so does the file once it is an empty object
 * with no comment. Malformed JSON throws MergeError.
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
  if (left !== text) left = withoutEmptied(path, left, original);
  if (emptiedFile(job, left)) emptied(into, path);
  else if (left !== text) into.content = bom + left;
  return into;
}
