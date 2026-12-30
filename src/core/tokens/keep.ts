import type { Node } from 'jsonc-parser';
import { entriesOf, valueAt } from '../inspect/json-nodes.js';
import { isReserved } from './references.js';
import { type Edit, indentAt, separatorAfter, sliceOf } from './splice.js';

/** A node and the text it is in. */
interface Part {
  readonly text: string;
  readonly node: Node;
}

/** What an imported token replaces in the one it takes the place of. */
const REPLACED = new Set(['$type', '$value', '$ref']);

/** Adds the members that only our object has, as edits of the export's text. */
function missingMembers(ours: Part, theirs: Part, isKept: (key: string) => boolean): Edit[] {
  const held = new Set(entriesOf(theirs.node).map(({ key }) => key));
  const missing = entriesOf(ours.node).filter(({ key }) => isKept(key) && !held.has(key));
  if (theirs.node.type !== 'object' || missing.length === 0) return [];
  const last = theirs.node.children?.at(-1);
  const at = last === undefined ? theirs.node.offset + 1 : last.offset + last.length;
  const separator = last === undefined ? ', ' : separatorAfter(theirs.text, last);
  const indent = indentAt(theirs.text, at);
  const texts = missing.map(
    ({ name, value }) => `${sliceOf(ours.text, name, '')}: ${sliceOf(ours.text, value, indent)}`,
  );
  return [{ from: at, to: at, text: (last === undefined ? '' : separator) + texts.join(separator) }];
}

/**
 * Keeps what a person or another tool wrote beside a value: the properties of a token that the export does not hold,
 * and the entries of `$extensions`, which the format forbids a tool to drop. The result is edits of the export's text.
 */
export function keptBeside(key: string, ours: Part, theirs: Part): Edit[] {
  if (key === '$extensions') return missingMembers(ours, theirs, () => true);
  if (isReserved(key)) return [];
  const mine = valueAt(ours.node, '$extensions');
  const other = valueAt(theirs.node, '$extensions');
  const extensions =
    mine === undefined || other === undefined
      ? []
      : keptBeside('$extensions', { ...ours, node: mine }, { ...theirs, node: other });
  return [...missingMembers(ours, theirs, (name) => isReserved(name) && !REPLACED.has(name)), ...extensions];
}
