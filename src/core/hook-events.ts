import { getNodeValue } from 'jsonc-parser';
import type { Brand } from './brand.js';
import { lenientRoot } from './json.js';
import { HOOK_EVENTS } from './manifest-schema.js';
import { isRecord } from './text.js';

/** One of the hook events the kit registers hooks on. */
export type HookEvent = (typeof HOOK_EVENTS)[number];

/** Of the events the kit uses, those on which a settings text registers kit hooks and those with hooks of the user's. */
export interface RegisteredEvents {
  readonly kit: readonly HookEvent[];
  readonly own: readonly HookEvent[];
  /** The text's `disableAllHooks`, or undefined when it sets none, so a file of lower precedence decides. */
  readonly disabled: boolean | undefined;
}

const itemsIn = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function handlersOn(hooks: Readonly<Record<string, unknown>>, event: HookEvent): Record<string, unknown>[] {
  const groups = itemsIn(hooks[event]).filter(isRecord);
  return groups.flatMap((group) => itemsIn(group.hooks).filter(isRecord));
}

// The kit's handler, in its exec form or a shell form the user gave it, names a script in the kit's hook folder.
function runsKit(handler: Readonly<Record<string, unknown>>, brand: Brand): boolean {
  return [handler.command, ...itemsIn(handler.args)].some(
    (word) => typeof word === 'string' && word.replaceAll('\\', '/').includes(`${brand.hookDir}/`),
  );
}

/**
 * The events on which a settings text registers hooks, the kit's apart from the user's, handler by handler, so a
 * group that holds both counts as both, and whether it turns every hook off. Only event names come back, never a
 * command from the settings.
 */
export function registeredEvents(settings: string | undefined, brand: Brand): RegisteredEvents {
  const root = lenientRoot(settings);
  const value: unknown = root === undefined ? undefined : getNodeValue(root);
  const { hooks: registered, disableAllHooks } = isRecord(value) ? value : {};
  const hooks = isRecord(registered) ? registered : {};
  const disabled = typeof disableAllHooks === 'boolean' ? disableAllHooks : undefined;
  const eventsWith = (kit: boolean): HookEvent[] =>
    HOOK_EVENTS.filter((event) =>
      handlersOn(hooks, event).some((handler) => runsKit(handler, brand) === kit),
    );
  return { kit: eventsWith(true), own: eventsWith(false), disabled };
}
