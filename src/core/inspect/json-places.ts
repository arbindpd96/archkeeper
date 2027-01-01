import type { Node } from 'jsonc-parser';
import { itemsOf, valueAt, wordsOf } from '../json-nodes.js';
import { readStrictJson, type StrictJson } from '../strict-json.js';
import type { InspectFinding } from './finding.js';
import type { Tally } from './listing.js';
import type { InspectView } from './view.js';

/** A JSON file of the folder while its findings are added. */
export interface JsonPlace extends Pick<StrictJson, 'lineOf'> {
  readonly tally: Pick<Tally, 'add' | 'skip'>;
  readonly file: string;
}

/** Opens a JSON file of the folder; undefined when it is absent, or not checked, which is recorded. */
export function jsonAt(
  view: InspectView,
  tally: JsonPlace['tally'],
  file: string,
): { readonly place: JsonPlace; readonly root: Node } | undefined {
  const read = view.read(file);
  if (read.kind !== 'text') return undefined;
  const json = readStrictJson(read.text);
  if (json.ok) return { place: { tally, file, lineOf: json.lineOf }, root: json.root };
  const { line, reason, problem } = json;
  tally.skip({ file, line, reason, problem });
  return undefined;
}

/** The command line of a hook or a server, and the node that says most about it: its arguments, if it has any. */
export function commandIn(node: Node): { readonly text: string; readonly at: Node } {
  const command = valueAt(node, 'command');
  const args = valueAt(node, 'args');
  const words = args?.type === 'array' ? itemsOf(args).map(wordsOf) : [wordsOf(args)];
  const text = [wordsOf(command), ...words].filter((word) => word !== '').join(' ');
  return { text, at: words.some((word) => word !== '') ? (args ?? node) : (command ?? node) };
}

/** Adds one finding at a node. */
export function addAt(
  { tally, file, lineOf }: JsonPlace,
  node: Node,
  finding: Omit<InspectFinding, 'file' | 'line' | 'kit'> & { readonly kit?: boolean },
): void {
  tally.add({ kit: false, ...finding, file, line: lineOf(node) });
}
