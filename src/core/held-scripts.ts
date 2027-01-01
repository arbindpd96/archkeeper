import { findNodeAtLocation, type Node } from 'jsonc-parser';
import type { Brand } from './brand.js';
import { findEntry } from './json-entries.js';
import { entryKey } from './json-keys.js';
import { lenientRoot } from './json.js';
import { HOOK_EVENTS, SETTINGS_FILE } from './manifest-schema.js';
import type { Plan } from './plan.js';
import type { PathState, Snapshot } from './plan-types.js';
import { hookKey } from './render-json.js';
import { LOCAL_SETTINGS_FILE } from './targets.js';

// Every hook handler's `command` and `args` strings, on every event, with backslashes as slashes.
function handlerWords(root: Node): string[] {
  const events = findNodeAtLocation(root, ['hooks']);
  if (events?.type !== 'object') return [];
  const groups = (events.children ?? []).flatMap((event) => event.children?.[1]?.children ?? []);
  return groups.flatMap((group) =>
    (findNodeAtLocation(group, ['hooks'])?.children ?? []).flatMap((handler) => {
      const args = findNodeAtLocation(handler, ['args'])?.children ?? [];
      return [findNodeAtLocation(handler, ['command']), ...args].flatMap((node) => {
        const word: unknown = node?.value;
        return typeof word === 'string' ? [word.replaceAll('\\', '/')] : [];
      });
    }),
  );
}

/**
 * Whether a settings text registers the hook script at a path, on any event.
 * A handler of the user's counts too when its command or arguments name that path.
 * Text that is not a JSON object registers nothing.
 */
export function scriptRegistrations(settings: string | undefined): (path: string) => boolean {
  const root = lenientRoot(settings);
  if (root === undefined) return () => false;
  const words = handlerWords(root);
  return (path) =>
    HOOK_EVENTS.some((event) => findEntry(root, entryKey(hookKey(event, path))) !== undefined) ||
    words.some((word) => word.includes(path));
}

/** Why a hook bundle stays where a plan would delete it: a hook that runs a missing file fails on every call. */
export const HELD_REASONS = {
  registered: `a hook registration in ${SETTINGS_FILE} still runs it`,
  unread: `${SETTINGS_FILE} is not a file the kit reads, so a registration there may still run it`,
  registeredLocally: `a hook registration in ${LOCAL_SETTINGS_FILE} still runs it`,
  unreadLocally: `${LOCAL_SETTINGS_FILE} is not a file the kit reads, so a registration there may still run it`,
} as const;

/** Why a hook bundle stays, or undefined where nothing may still run it. */
export type Held = (script: string) => string | undefined;

function runs(registered: (path: string) => boolean, reason: string): Held {
  return (script) => (registered(script) ? reason : undefined);
}

function anyBundle(brand: Brand, reason: string): Held {
  return (script) => (script.startsWith(`${brand.hookDir}/`) ? reason : undefined);
}

function heldInProject(planned: string | null | undefined, state: PathState | undefined, brand: Brand): Held {
  if (planned !== undefined) return runs(scriptRegistrations(planned ?? undefined), HELD_REASONS.registered);
  if (state === undefined || state.kind === 'file') {
    return runs(scriptRegistrations(state?.content), HELD_REASONS.registered);
  }
  return anyBundle(brand, HELD_REASONS.unread);
}

// The local settings, which the kit never writes, may register a kit bundle as well (reference §1).
function heldLocally(local: PathState | undefined, brand: Brand): Held {
  if (local === undefined) return () => undefined;
  if (local.kind !== 'file') return anyBundle(brand, HELD_REASONS.unreadLocally);
  return runs(scriptRegistrations(local.content), HELD_REASONS.registeredLocally);
}

/**
 * Why each hook bundle stays: the project's or the local settings may still run it.
 * `planned` is the new text of the project's, null when the plan deletes them, undefined when it leaves `state` as it is.
 * Settings the kit cannot read may register any bundle, so every one stays.
 */
export function heldBundles(
  planned: string | null | undefined,
  state: PathState | undefined,
  local: PathState | undefined,
  brand: Brand,
): Held {
  const project = heldInProject(planned, state, brand);
  const locally = heldLocally(local, brand);
  return (script) => project(script) ?? locally(script);
}

/**
 * The hook scripts that `plan` deletes although some settings may still run them, each with why.
 * Without its script, such a hook would fail before every matching tool call.
 */
export function keepingRegisteredScripts(
  plan: Plan,
  snapshot: Snapshot,
  brand: Brand,
): ReadonlyMap<string, string> {
  const local = snapshot.get(LOCAL_SETTINGS_FILE);
  const held = heldBundles(plan.writes.get(SETTINGS_FILE), snapshot.get(SETTINGS_FILE), local, brand);
  return new Map(
    [...plan.writes].flatMap(([path, content]) => {
      const why = content === null ? held(path) : undefined;
      return why === undefined ? [] : [[path, why] as const];
    }),
  );
}
