import { resolvedImport } from '../../imports.js';
import { folderOf } from '../../paths.js';
import { type CheckContext, type Draft, filesWithin, lastName } from '../check-context.js';
import { exemptIn } from '../exempt.js';
import { shown } from '../fix-text.js';
import { isPrivatePath } from '../import-target.js';
import { MAX_HOPS } from '../load-graph.js';
import { PLACEHOLDER } from '../named-path.js';
import { plainLines } from './plain-lines.js';

/** An entry of a drawn tree: its path below the tree's root, or undefined for one that names no file. */
interface Entry {
  readonly path: string | undefined;
  readonly line: number;
  /** Whether the remark about it says that it is planned or an example. */
  readonly isPlanned: boolean;
}

interface Tree {
  /** The line above the first branch, which may name the folder that is drawn. */
  readonly root: string;
  readonly entries: Entry[];
}

const BRANCH = /^([\s>│|]*)(?:[├└][─-]+|[|`+]--+)\s*(\S.*)$/;
/** Where the name of an entry ends and a remark about it starts. */
const REMARK = /\s{2,}|\s(?=[#(←→–—-]|=>|\/\/)/;
/** An arrow after a name, which may mean a move or an alias, so that the name need not be there. */
const ARROW = /^\s*(?:->|=>|→)/;
/** What no name has. Text with two or more spaces is a sentence, which no finding repeats. */
const NO_NAME = /^\(|[,:|…]|^\.+$|\s\/|^[^.]*\s|\s\S*\s/;
/** Words above a tree or beside an entry that say it shows what may be, not what is. */
const NOT_YET =
  /\b(?:examples?|samples?|templates?|targets?|proposed|planned|future|new|should|would|will|creates?|add(?:ing)?|todo|not (?:there )?yet|typical|generate[sd]?|like|geplant\w*|beispiel\w*|ejemplos?|exemples?)\b/i;
const HEADING = /^\s{0,3}#{1,6}\s/;
const OPTIONAL = /\b(?:optional|examples?|ignored|not committed|local only)\b/i;
/** The most characters of a line and entries of a file that are looked at, so that a hostile file stays quick. */
const MAX_LINE = 300;
const MAX_ENTRIES = 1_000;

function remarkIn(text: string): string {
  const at = text.search(REMARK);
  return at === -1 ? '' : text.slice(at);
}

function nameIn(text: string): string | undefined {
  const remark = remarkIn(text);
  const plain = text
    .slice(0, text.length - remark.length)
    .trim()
    .replace(/\/$/, '');
  const isNone = plain === '' || NO_NAME.test(plain) || PLACEHOLDER.test(plain) || ARROW.test(remark);
  return isNone ? undefined : plain;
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
    return { path, line, isPlanned: NOT_YET.test(remarkIn(written)) };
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
  // A private file such as `.env` belongs to one machine, so nothing is wrong where it is not there.
  return (
    isPrivatePath(path) ||
    view.real(path).kind !== 'missing' ||
    shortNames(folderOf(path)).has(lastName(path))
  );
}

/** An {@link Entry} with a name, by its path in the project. */
type Placed = Entry & { readonly path: string };

/** The entries that are gone, seen from the folder where most of the tree is there; none where little of it is. */
function goneFrom(context: CheckContext, file: string, { root, entries }: Tree): Placed[] {
  const own = nameIn(root);
  const folders = ['', folderOf(file)].flatMap((folder) => {
    const named = own === undefined ? undefined : resolvedImport(folder, own);
    return named === undefined ? [folder] : [named, folder];
  });
  const known = entries.flatMap(({ path, ...entry }): Placed[] =>
    path === undefined ? [] : [{ ...entry, path }],
  );
  const seen = [...new Set(folders)].map((folder) => {
    const placed = known.flatMap((entry): Placed[] => {
      const path = resolvedImport(folder, entry.path);
      return path === undefined ? [] : [{ ...entry, path }];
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
  const isExpected = ({ line, isPlanned }: Placed): boolean =>
    isPlanned || isExempt(line) !== undefined || OPTIONAL.test((lines[line - 1] ?? '').slice(0, MAX_LINE));
  const headings = plainLines(context, file).filter((one) => HEADING.test(one.text));
  let left = MAX_ENTRIES;
  return context.pieces(file).flatMap(({ kind, text, line }): Draft[] => {
    if (kind !== 'code') return [];
    const trees = treesIn(lines.slice(line - 1, line - 1 + text.split('\n').length), line);
    const count = trees.reduce((sum, { entries }) => sum + entries.length, 0);
    left -= count;
    if (count === 0 || left < 0) return [];
    const intro = lines.slice(Math.max(0, line - 3), line - 1).join(' ');
    const heading = headings.findLast((one) => one.line < line)?.text ?? '';
    if (NOT_YET.test(intro.slice(-MAX_LINE)) || NOT_YET.test(heading.slice(0, MAX_LINE))) return [];
    return trees.flatMap((tree) =>
      goneFrom(context, file, tree)
        .filter((gone) => !isExpected(gone))
        .map((gone) => treeFinding(file, gone, `${file}:${String(tree.entries[0]?.line)}`)),
    );
  });
}

function treeFinding(file: string, { path, line }: Placed, tree: string): Draft {
  return {
    id: 'MEM-32',
    severity: 'info',
    file,
    line,
    problem: `this file tree shows ${shown(path)}, which is not there.`,
    why: 'Claude may look for it, or work from a layout the project no longer has.',
    fix: 'correct the tree, or delete it: Claude can list the folders itself.',
    missing: path,
    elsewhere: 'drop',
    group: { key: `MEM-32 ${tree}`, others: 'entries in this tree' },
  };
}

/** MEM-32: the entries of a hand-drawn file tree that are not in the project, as one finding for each tree. */
export function treeHeuristic(context: CheckContext): Draft[] {
  return filesWithin(context, MAX_HOPS).flatMap(({ path }) => treeFindings(context, path));
}
