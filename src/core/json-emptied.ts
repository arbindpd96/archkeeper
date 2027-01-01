import { findNodeAtLocation, type Node } from 'jsonc-parser';
import { parseDocument, withoutNode } from './json-entries.js';
import { NAMED_ENTRIES } from './json-keys.js';
import { HOOK_EVENTS } from './manifest-schema.js';
import { PERMISSION_LISTS } from './render-json.js';

// Deepest first, so a list a run empties goes before the object that holds it.
const CONTAINERS: readonly (readonly string[])[] = [
  ...PERMISSION_LISTS.map((list) => ['permissions', list]),
  ...HOOK_EVENTS.map((event) => ['hooks', event]),
  ['permissions'],
  ['hooks'],
  ...NAMED_ENTRIES.map((name) => [name]),
];

function childCount(node: Node | undefined): number {
  return node?.children?.length ?? 0;
}

/**
 * The text without each kit container (`permissions.<list>`, `hooks.<event>`, `permissions`, `hooks`, and the objects
 * of `NAMED_ENTRIES`) that held an entry in `original`, the document as the run read it, and holds none in `text`,
 * deepest first: the run's own removals emptied it, so it held only kit entries (#41). One that holds a comment stays,
 * as does every container that was already empty.
 */
export function withoutEmptyContainers(path: string, text: string, original: Node): string {
  let result = text;
  for (const at of CONTAINERS) {
    const node = findNodeAtLocation(parseDocument(path, result), [...at]);
    const emptied = childCount(findNodeAtLocation(original, [...at])) > 0 && childCount(node) === 0;
    if (emptied && node?.parent !== undefined) result = withoutNode(result, node.parent) ?? result;
  }
  return result;
}

/** Whether a JSON text is an empty object with no comment, so a file that holds it holds nothing of anyone's. */
export function isEmptyObject(text: string): boolean {
  return text.replace(/\s/gu, '') === '{}';
}
