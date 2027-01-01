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
 * Whether the settings text registers the hook script at a path, on any event: in the kit's exec form, or in a
 * handler of the user's whose `command` or one of whose `args` names the script's project path, such as
 * `node "$CLAUDE_PROJECT_DIR/<path>"`. Text that is not a JSON object registers nothing.
 */
export function scriptRegistrations(settings: string | undefined): (path: string) => boolean {
  const root = lenientRoot(settings);
  if (root === undefined) return () => false;
  const words = handlerWords(root);
  return (path) =>
    HOOK_EVENTS.some((event) => findEntry(root, entryKey(hookKey(event, path))) !== undefined) ||
    words.some((word) => word.includes(path));
}

/** Why a hook bundle stays where a plan would delete it, in update and uninstall alike, so no hook runs a missing file. */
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
 * Why each hook bundle stays: a registration in the settings a plan leaves still runs it, on any event, where
 * `planned` is their new text, null when the plan deletes them and undefined when it leaves `state` as it is, or a
 * registration in the local settings does; settings that are not a regular file may register any bundle in the hook
 * folder, so every one there stays.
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
 * The hook scripts that `plan` deletes while the settings it leaves, or the local settings of the `snapshot` it was
 * planned from, may still run one (`heldBundles`), each with why, such as a kit registration the user changed or a
 * symlinked settings file: without its script, `node` would fail before every matching tool call. Empty when the
 * plan deletes no such script.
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
