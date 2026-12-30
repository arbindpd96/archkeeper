import { findNodeAtLocation, type Node } from 'jsonc-parser';
import { handlerArgs, withoutNode } from './json-entries.js';
import type { EntryKey } from './json-keys.js';
import { hookArgument } from './render-json.js';

/** A settings group that runs a kit hook and hooks of the user's beside it. */
export interface SharedGroup {
  /** The kit's own handlers in the group, in the order of the text. */
  readonly kit: readonly Node[];
  /** The group as it would be without the user's hooks, to compare with what the kit writes. */
  readonly kitOnly: Node;
}

/** Tells the kit's handlers in a hook group from the user's; undefined where the group holds only one of the two. */
export function sharedGroup(group: Node, key: EntryKey): SharedGroup | undefined {
  if (key.match !== 'hook') return undefined;
  const list = findNodeAtLocation(group, ['hooks']);
  const handlers = list?.children ?? [];
  const kit = handlers.filter((handler) => handlerArgs(handler).includes(hookArgument(key.id)));
  if (list === undefined || kit.length === 0 || kit.length === handlers.length) return undefined;
  const children = (group.children ?? []).map((property) => {
    if (property !== list.parent) return property;
    const [name] = property.children ?? [];
    return {
      ...property,
      children: [...(name === undefined ? [] : [name]), { ...list, children: [...kit] }],
    };
  });
  return { kit, kitOnly: { ...group, children } };
}

/** The text without the kit's handlers of a shared group; undefined when one of them holds a comment. */
export function withoutKitHandlers(text: string, { kit }: SharedGroup): string | undefined {
  // From the last to the first, so the offsets of those still to go stay true.
  return [...kit]
    .reverse()
    .reduce<string | undefined>(
      (left, handler) => (left === undefined ? undefined : withoutNode(left, handler)),
      text,
    );
}
