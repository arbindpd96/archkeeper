import type { Brand } from './brand.js';

/** The Stop hook that each of these modules had of its own before the `turn` hook spoke for it. */
const NAMES: ReadonlyMap<string, string> = new Map([
  ['stop-check', 'stop-check'],
  ['proof', 'proof-stop'],
  ['feature-memory', 'memory-stop'],
]);

// The hooks load this file, so it takes no schema and with it no library.
const SETTINGS = '.claude/settings.json';

/** Where a module's own Stop hook was: its script, and the key of its registration in the lock. */
export interface OwnStopHook {
  readonly script: string;
  readonly key: string;
}

/** A removal as the lock records it, whose fields nobody has checked yet when a hook reads it. */
export interface RemovalRead {
  readonly path?: unknown;
  readonly key?: unknown;
}

/** The Stop hook a module had of its own; undefined for a module that never had one. */
export function ownStopHook(module: string, { hookDir }: Pick<Brand, 'hookDir'>): OwnStopHook | undefined {
  const name = NAMES.get(module);
  if (name === undefined) return undefined;
  const script = `${hookDir}/${name}.mjs`;
  return { script, key: `hooks.Stop ${script}` };
}

/** Whether a removal in the lock is that of a module's own Stop hook: its script, or its registration. */
export function isRemovalOf({ script, key }: OwnStopHook, removal: RemovalRead): boolean {
  return removal.path === script || (removal.path === SETTINGS && removal.key === key);
}

/**
 * Why `turn` says nothing for a module, which then has the say of its own hook or of the person who took that out.
 * `owned` tells whether the lock still owns a registration.
 */
export function whyLeftOut(
  hook: OwnStopHook,
  owned: (key: string) => boolean,
  removed: readonly RemovalRead[],
): 'taken out' | 'still there' | undefined {
  if (removed.some((removal) => isRemovalOf(hook, removal))) return 'taken out';
  return owned(hook.key) ? 'still there' : undefined;
}
