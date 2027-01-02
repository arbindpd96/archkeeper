import { HELD } from './held-cause.js';
import type { OpKind } from './plan-types.js';

/** What happens to one kit entry: the operation, and whether to write it, own it, disown it or record its removal. */
export interface Step {
  readonly kind: OpKind;
  readonly reason: string;
  readonly write?: boolean;
  readonly own?: boolean;
  readonly removal?: boolean;
}

/** Why an entry of the kit that is gone never comes back. */
export const ENTRY_DELETED = `${HELD.deleted} the kit entry; recorded in removed[] so it is never added back`;

/**
 * Decides what happens to one kit entry of a co-owned JSON file (ADR-0014).
 * `base` is the hash in the lock and `current` that of the entry in the file, each undefined where there is none.
 */
export function decideEntry(kitHash: string, base: string | undefined, current: string | undefined): Step {
  if (current === undefined && base === undefined) {
    return { kind: 'mergeJson', reason: 'adds the kit entry', write: true, own: true };
  }
  if (current === undefined) {
    return { kind: 'respectRemoval', reason: ENTRY_DELETED, removal: true };
  }
  if (base === undefined) {
    return { kind: 'skip', reason: 'the user already has this entry, so it stays theirs' };
  }
  if (current === base && kitHash === base) return { kind: 'skip', reason: 'unchanged' };
  if (current === base) {
    const reason = 'unchanged since the kit wrote it, so it gets the new kit version';
    return { kind: 'mergeJson', reason, write: true, own: true };
  }
  if (current === kitHash) return { kind: 'adopt', reason: 'already holds the kit version', own: true };
  return { kind: 'skip', reason: HELD.changed };
}
