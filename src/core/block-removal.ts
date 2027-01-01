import { blockParts, type BlockPart, type BlocksFile, partText, type TextPart } from './blocks-file.js';
import { markerStyle } from './markers.js';
import { memoryImportList } from './memory-imports.js';
import { BYTE_ORDER_MARK, quoted } from './text.js';

type Part = TextPart | BlockPart;

// An empty line ending the text before a block, and one starting the text after it; text parts start at a line.
const BLANK_END = /(?:^|\n)(\r?\n)$/;
const BLANK_START = /^\r?\n/;

/** The whole text of a parsed blocks file, its byte-order mark included. */
export function blocksText(file: BlocksFile): string {
  return (file.bom ? BYTE_ORDER_MARK : '') + file.parts.map(partText).join('');
}

// Drops the empty line that ends the text right above a removed block, when there is one.
function droppedBlankAbove(parts: Part[]): boolean {
  const last = parts.at(-1);
  if (last?.kind !== 'text') return false;
  const blank = BLANK_END.exec(last.text)?.[1];
  if (blank === undefined) return false;
  parts.pop();
  const text = last.text.slice(0, last.text.length - blank.length);
  if (text !== '') parts.push({ kind: 'text', text });
  return true;
}

/**
 * The file without the named blocks and the one blank line `editBlocks` put beside each.
 * A file the kit only added blocks to comes back byte for byte, except for a final newline it did not have.
 */
export function withoutBlocks(file: BlocksFile, ids: ReadonlySet<string>): BlocksFile {
  if (ids.size === 0) return file;
  const parts: Part[] = [];
  let dropBelow = false;
  for (const part of file.parts) {
    if (part.kind === 'block' && ids.has(part.id)) {
      dropBelow = !droppedBlankAbove(parts);
      continue;
    }
    const text = part.kind === 'text' && dropBelow ? part.text.replace(BLANK_START, '') : partText(part);
    if (part.kind === 'block') parts.push(part);
    else if (text !== '') parts.push({ kind: 'text', text });
    dropBelow = false;
  }
  return { ...file, parts };
}

function counted(lists: readonly (readonly string[])[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const target of lists.flat()) counts.set(target, (counts.get(target) ?? 0) + 1);
  return counts;
}

// Each target `left` holds more often than `right`.
function beyond(left: ReadonlyMap<string, number>, right: ReadonlyMap<string, number>): string[] {
  return [...left].filter(([target, count]) => count > (right.get(target) ?? 0)).map(([target]) => target);
}

function changeWords(lost: readonly string[], gained: readonly string[]): string {
  const names = (targets: readonly string[]): string =>
    targets.map((target) => quoted(`@${target}`)).join(', ');
  const parts = [
    ...(lost.length === 0 ? [] : [`no longer import ${names(lost)}`]),
    ...(gained.length === 0 ? [] : [`import ${names(gained)}`]),
  ];
  return `taking its lines out would join the text around it so that the file would ${parts.join(' and ')}`;
}

/**
 * Why the named blocks of a Markdown file must stay, or undefined when they can go.
 * They stay if the user's own text would then import other files, or if the kit cannot read the imports.
 */
export function importChange(path: string, file: BlocksFile, ids: ReadonlySet<string>): string | undefined {
  if (markerStyle(path) !== 'html' || ids.size === 0) return undefined;
  const own = [...blockParts(file)]
    .filter(([id]) => ids.has(id))
    .map(([, part]) => memoryImportList(part.body));
  // Taking lines out joins the text around them, which can drop or add an import.
  // An example is `[rules]:` above a block and `@AGENTS.md` below it.
  const now = memoryImportList(blocksText(file));
  const after = memoryImportList(blocksText(withoutBlocks(file, ids)));
  if (now === undefined || after === undefined || own.includes(undefined)) {
    return 'the kit cannot read what the file imports, so it cannot tell whether taking it out changes that';
  }
  const ownCounts = counted(own.filter((list) => list !== undefined));
  const expected = new Map(
    [...counted([now])].map(([target, count]) => [target, count - (ownCounts.get(target) ?? 0)]),
  );
  const left = counted([after]);
  const lost = beyond(expected, left);
  const gained = beyond(left, expected);
  return lost.length === 0 && gained.length === 0 ? undefined : changeWords(lost, gained);
}
