import type { Node } from 'jsonc-parser';
import { entriesOf, valueAt } from '../json-nodes.js';
import { shownPath } from '../shown.js';
import { Misread, mustBeShort } from './misread.js';

/** A reference as written, and the names it leads through. */
export interface Reference {
  readonly node: Node;
  /** Gives the written text, escaped and cut, for a message. */
  readonly shown: () => string;
  readonly names: readonly string[];
  /** Whether it is a JSON Pointer, which may lead to a part of a token, and not a `{group.token}`. */
  readonly isPointer: boolean;
}

/** A name that belongs to the format, such as `$type`; `$root` names a token. */
export function isReserved(name: string): boolean {
  return name.startsWith('$') && name !== '$root';
}

/** Whether a pointer leads to a part of a token's value, such as one channel of a color. */
export function pointsInside(pointer: string): boolean {
  return pointer
    .replace(/\/\$value$/, '')
    .split('/')
    .some(isReserved);
}

function pointerNames(text: string): string[] | undefined {
  if (!/^#(?:\/|$)/.test(text)) return undefined;
  const names = text.slice(2);
  return names === '' ? [] : names.split('/').map((name) => name.replaceAll('~1', '/').replaceAll('~0', '~'));
}

/** Reads `{group.token}` or `#/group/token`; a link to another file is no reference of the format, and is not followed. */
export function referenceAt(node: Node, curly = true): Reference {
  const text = String(node.value ?? '');
  mustBeShort(text);
  const inBraces = curly ? /^\{([^{}]+)\}$/.exec(text)?.[1] : undefined;
  const names = inBraces?.split('.') ?? pointerNames(text);
  const shown = (): string => shownPath(text);
  if (node.type === 'string' && names !== undefined) {
    return { node, shown, names, isPointer: inBraces === undefined };
  }
  throw new Misread(node, `has no reference that can be read in this file: ${shown()}`);
}

/** The names of the token or group a text refers to, without those inside its value; none when it is no reference. */
export function targetNames(node: Node): readonly string[] {
  if (!/^[{#]/.test(String(node.value))) return [];
  try {
    const { names } = referenceAt(node);
    const inside = names.findIndex(isReserved);
    return inside === -1 ? names : names.slice(0, inside);
  } catch (error) {
    if (error instanceof Misread) return [];
    throw error;
  }
}

/** The reference a value is, or undefined when it is a value of its own. */
export function referenceIn(node: Node): Reference | undefined {
  if (node.type === 'string' && /[{}]/.test(String(node.value))) {
    const reference = referenceAt(node);
    if (!reference.isPointer) return reference;
  }
  const pointer = valueAt(node, '$ref');
  if (pointer === undefined) return undefined;
  const beside = entriesOf(node).find(({ key }) => !isReserved(key));
  if (beside === undefined) return referenceAt(pointer, false);
  throw new Misread(beside.name, `holds ${shownPath(beside.key)} beside a $ref`);
}
