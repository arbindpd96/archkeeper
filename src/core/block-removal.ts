import { blockParts, type BlockPart, type BlocksFile, type TextPart } from './blocks-file.js';
import { markerStyle } from './markers.js';
import { memoryImportList } from './memory-imports.js';
import { BYTE_ORDER_MARK, quoted } from './text.js';

type Part = TextPart | BlockPart;

// An empty line ending the text before a block, and one starting the text after it; text parts start at a line.
const BLANK_END = /(?:^|\n)(\r?\n)$/;
const BLANK_START = /^\r?\n/;

function partText(part: Part): string {
  return part.kind === 'text' ? part.text : `${part.begin}${part.body}${part.end}`;
}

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
 * The file without the blocks `ids` names, each taken out with the one blank line `editBlocks` put beside it while
 * that line is still there: the empty line right above the block, else the one right below it. A file the kit
 * only added blocks to so comes back byte for byte, but for the final newline `editBlocks` gave a file that ended
 * without one, which nothing records; every other byte stays as it is.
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
 * Why taking the blocks `ids` out of a Markdown file would change which files its own text imports, or undefined
 * when it would not: the text with the blocks' lines actually taken out must import what the text imports now,
 * repeats counted, less the blocks' own imports, since joined lines can drop or add an import, as `[rules]:`
 * above a block and `@AGENTS.md` below it do (#40, #41). A file whose imports the kit cannot read keeps them too.
 */
export function importChange(path: string, file: BlocksFile, ids: ReadonlySet<string>): string | undefined {
  if (markerStyle(path) !== 'html' || ids.size === 0) return undefined;
  const own = [...blockParts(file)]
    .filter(([id]) => ids.has(id))
    .map(([, part]) => memoryImportList(part.body));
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
