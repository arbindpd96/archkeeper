import type { Brand } from './brand.js';
import { contentHash } from './hash.js';
import { findEntry, parseDocument } from './json-entries.js';
import { entryKey } from './json-keys.js';
import type { Lock, Removal } from './lock.js';
import { SETTINGS_FILE } from './manifest-schema.js';
import { isRemovalOf, type OwnStopHook, ownStopHook } from './own-stop-hook.js';
import type { PlanOp, Snapshot } from './plan-types.js';
import { withoutBom } from './text.js';

/** What both functions below look at: the project's files and the modules that are on. */
interface Installed {
  readonly snapshot: Snapshot;
  readonly modules: readonly string[];
  readonly brand: Brand;
}

function hooksOf(modules: readonly string[], brand: Brand): OwnStopHook[] {
  return modules.flatMap((module) => ownStopHook(module, brand) ?? []);
}

function isRegistered(snapshot: Snapshot, { key }: OwnStopHook): boolean {
  const state = snapshot.get(SETTINGS_FILE);
  if (state?.kind !== 'file') return false;
  return findEntry(parseDocument(SETTINGS_FILE, withoutBom(state.content)), entryKey(key)) !== undefined;
}

/**
 * The removals of Stop hooks that a person took out by hand before the kit gave them up, by script or registration.
 * Without them `turn` would speak for a module whose hook its user did not want.
 */
export function takenOutByHand(
  previous: Lock,
  next: ReadonlyMap<string, string> | undefined,
  { snapshot, modules, brand }: Installed,
): Removal[] {
  const owned = previous.json.get(SETTINGS_FILE);
  return hooksOf(modules, brand)
    .filter(({ key }) => owned?.has(key) === true && next?.has(key) !== true)
    .filter(
      (hook) =>
        !isRegistered(snapshot, hook) ||
        (previous.files.has(hook.script) && snapshot.get(hook.script) === undefined),
    )
    .map(({ key }) => ({ path: SETTINGS_FILE, key }));
}

/** The registrations of Stop hooks whose script a person changed: each goes on alone, as a changed registration does. */
export function changedStopHooks(
  previous: Lock,
  { snapshot, modules, brand }: { snapshot: Snapshot; modules: readonly string[]; brand: Brand },
): ReadonlySet<string> {
  const changed = hooksOf(modules, brand).filter(({ script }) => {
    const state = snapshot.get(script);
    const entry = previous.files.get(script);
    if (state?.kind !== 'file' || entry === undefined) return false;
    return ![entry.base, entry.pending].includes(contentHash(state.content));
  });
  return new Set(changed.map(({ key }) => key));
}

/** A lock after a restore of the settings, and an operation for each module that `turn` speaks for again. */
export interface SpokenForAgain {
  readonly lock: Lock;
  readonly ops: readonly PlanOp[];
}

/** Forgets that a person took out a Stop hook the kit no longer has. One that still stands in the settings stays. */
export function spokenForAgain(lock: Lock, { snapshot, modules, brand }: Installed): SpokenForAgain {
  const owned = lock.json.get(SETTINGS_FILE) ?? new Map<string, string>();
  const back = hooksOf(modules, brand).filter(
    (hook) =>
      !isRegistered(snapshot, hook) &&
      (owned.has(hook.key) || lock.removed.some((removal) => isRemovalOf(hook, removal))),
  );
  if (back.length === 0) return { lock, ops: [] };
  const keys = new Set(back.map(({ key }) => key));
  const json = new Map(lock.json).set(SETTINGS_FILE, new Map([...owned].filter(([key]) => !keys.has(key))));
  const removed = lock.removed.filter((removal) => !back.some((hook) => isRemovalOf(hook, removal)));
  const reason = 'the turn hook speaks for it again';
  return {
    lock: { ...lock, json, removed },
    ops: back.map(({ key }) => ({ kind: 'adopt', path: SETTINGS_FILE, entry: key, reason })),
  };
}
