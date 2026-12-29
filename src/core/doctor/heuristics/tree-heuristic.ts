import { folderOf, resolved } from '../../import-blocks.js';
import { type CheckContext, type Draft, filesWithin, lastName } from '../check-context.js';
import { exemptIn } from '../exempt.js';
import { shown } from '../fix-text.js';
import { MAX_HOPS } from '../load-graph.js';
import { PLACEHOLDER } from '../named-path.js';

/** An entry of a drawn tree: its path below the tree's root, or undefined for one that names no file. */
interface Entry {
  readonly path: string | undefined;
  readonly line: number;
}

interface Tree {
  /** The line above the first branch, which may name the folder that is drawn. */
  readonly root: string;
  readonly entries: Entry[];
}

const BRANCH = /^([\s>│|]*)(?:[├└][─-]+|[|`+]--+)\s*(\S.*)$/;
/** Where the name of an entry ends and a remark about it starts. */
const REMARK = /\s{2,}|\s(?=[#(←–—-]|\/\/)/;
const NO_NAME = /^\(|[,:|…]|^\.+$|\s\/|^[^.]*\s/;
/** Words before a tree that say it shows what may be, not what is. */
const NOT_YET =
  /\b(?:examples?|samples?|templates?|targets?|proposed|planned|future|new|should|would|will|creates?|typical|generate[sd]?|like)\b/i;
const OPTIONAL = /\b(?:optional|examples?|ignored|not committed|local only)\b/i;
/** The most characters of a line and entries of a file that are looked at, so that a hostile file stays quick. */
const MAX_LINE = 300;
const MAX_ENTRIES = 1_000;

function nameIn(text: string): string | undefined {
  const [name = ''] = text.split(REMARK, 1);
  const plain = name.trim().replace(/\/$/, '');
  return plain === '' || NO_NAME.test(plain) || PLACEHOLDER.test(plain) ? undefined : plain;
}

/** Reads the branches of one tree, top to bottom, each below the nearest one above it that starts further left. */
function entryReader(): (before: string, written: string, line: number) => Entry {
  let above: { readonly column: number; readonly path: string | undefined }[] = [];
  return (before, written, line) => {
    const column = before.length;
    above = above.filter((one) => one.column < column);
    const parent = above.at(-1);
    const name = nameIn(written);
    const isKnown = name !== undefined && (parent === undefined || parent.path !== undefined);
    const path = isKnown ? [parent?.path ?? [], name].flat().join('/') : undefined;
    above.push({ column, path });
    return { path, line };
  };
}

function treesIn(lines: readonly string[], first: number): Tree[] {
  const trees: Tree[] = [];
  let root = '';
  let read: ReturnType<typeof entryReader> | undefined;
  for (const [index, long] of lines.entries()) {
    const text = long.slice(0, MAX_LINE);
    const [, before = '', written] = BRANCH.exec(text) ?? [];
    if (written !== undefined) {
      if (read === undefined) trees.push({ root, entries: [] });
      read ??= entryReader();
      trees.at(-1)?.entries.push(read(before, written, first + index));
    } else if (!/^[\s>│|]*$/.test(text)) {
      root = text.replace(/^[\s>]+/, '');
      read = undefined;
    }
  }
  return trees;
}

function isThere({ view, shortNames }: CheckContext, path: string): boolean {
  return view.real(path).kind !== 'missing' || shortNames(folderOf(path)).has(lastName(path));
}

/** The entries that are gone, seen from the folder where most of the tree is there; none where little of it is. */
function goneFrom(
  context: CheckContext,
  file: string,
  { root, entries }: Tree,
): { path: string; line: number }[] {
  const own = nameIn(root);
  const folders = ['', folderOf(file)].flatMap((folder) => {
    const named = own === undefined ? undefined : resolved(folder, own);
    return named === undefined ? [folder] : [named, folder];
  });
  const known = entries.flatMap(({ path, line }) => (path === undefined ? [] : [{ path, line }]));
  const seen = [...new Set(folders)].map((folder) => {
    const placed = known.flatMap(({ path, line }) => {
      const at = resolved(folder, path);
      return at === undefined ? [] : [{ path: at, line }];
    });
    return placed.filter(({ path }) => !isThere(context, path));
  });
  const fewest = seen.reduce((least, gone) => (gone.length < least.length ? gone : least), known);
  const there = known.length - fewest.length;
  if (there < 2 || there < fewest.length) return [];
  // What is in a folder that is gone needs no finding of its own.
  const paths = new Set(fewest.map(({ path }) => path));
  return fewest.filter(({ path }) => !paths.has(folderOf(path)));
}

function treeFindings(context: CheckContext, file: string): Draft[] {
  const { lfText } = context.graph.file(file);
  if (!/[├└]|[|`+]--/.test(lfText)) return [];
  const lines = lfText.split('\n');
  const isExempt = exemptIn(lfText);
  const isPlanned = (line: number): boolean =>
    isExempt(line) !== undefined || OPTIONAL.test((lines[line - 1] ?? '').slice(0, MAX_LINE));
  let left = MAX_ENTRIES;
  return context.pieces(file).flatMap(({ kind, text, line }): Draft[] => {
    if (kind !== 'code') return [];
    const intro = lines.slice(Math.max(0, line - 3), line - 1).join(' ');
    const trees = treesIn(lines.slice(line - 1, line - 1 + text.split('\n').length), line);
    const count = trees.reduce((sum, { entries }) => sum + entries.length, 0);
    left -= count;
    if (count === 0 || left < 0 || NOT_YET.test(intro.slice(-MAX_LINE))) return [];
    return trees
      .flatMap((tree) => goneFrom(context, file, tree))
      .filter((gone) => !isPlanned(gone.line))
      .map((gone) => ({
        id: 'MEM-32',
        severity: 'info',
        file,
        line: gone.line,
        problem: `this file tree shows ${shown(gone.path)}, which is not there.`,
        why: 'Claude may look for it, or work from a layout the project no longer has.',
        fix: 'correct the tree, or delete it: Claude can list the folders itself.',
        missing: gone.path,
        elsewhere: 'drop',
      }));
  });
}

/** MEM-32: an entry of a hand-drawn file tree that is not in the project. */
export function treeHeuristic(context: CheckContext): Draft[] {
  return filesWithin(context, MAX_HOPS).flatMap(({ path }) => treeFindings(context, path));
}
