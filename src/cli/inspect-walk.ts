import { type Dirent, lstatSync, opendirSync } from 'node:fs';
import path from 'node:path';
import type { InspectLimits } from '../core/inspect/limits.js';
import type { InspectBelow, NotCheckedReason } from '../core/inspect/view.js';
import { compareText } from '../core/text.js';
import type { Found } from './inspect-lookup.js';

/** What a walk of the inspected folder works with. */
export interface WalkContext {
  readonly root: string;
  readonly limits: InspectLimits;
  readonly locate: (relative: string) => Found;
  /** The folders that were read to their end and hold nothing. */
  readonly empty: Set<string>;
  /** Records a place that was not checked. */
  readonly skip: (file: string, reason: NotCheckedReason) => void;
}

/** How many more entries may be met; one count for all the folders that share it. */
export interface EntryBudget {
  left: number;
  /** Whether an entry past the last one was there, so that nothing more is read. */
  over: boolean;
}

const GIT_FOLDER = '.git';
const READ_AHEAD = 256;
// Stands for the identity of `.git` in a folder that lies in one itself.
const WITHIN_GIT = 'within';
// What Node.js puts in a name for bytes that are not UTF-8.
const REPLACED = '\uFFFD';

function childOf(folder: string, name: string): string {
  return folder === '' ? name : `${folder}/${name}`;
}

function levelOf(folder: string): number {
  return folder === '' ? 0 : folder.split('/').length;
}

// Reads a folder entry by entry, so that one of a million names costs no more than the budget.
function readEntries(real: string, budget: EntryBudget, entries: Dirent[]): void {
  const opened = opendirSync(real, { bufferSize: READ_AHEAD });
  try {
    for (let entry = opened.readSync(); entry !== null; entry = opened.readSync()) {
      budget.over = budget.left === 0;
      if (budget.over) return;
      budget.left -= 1;
      entries.push(entry);
    }
  } finally {
    opened.closeSync();
  }
}

// What a folder gave before it failed still counts.
function entriesIn(context: WalkContext, folder: string, real: string, budget: EntryBudget): Dirent[] {
  const entries: Dirent[] = [];
  try {
    readEntries(real, budget, entries);
    if (budget.over) context.skip('.', 'too-many-entries');
    else if (entries.length === 0) context.empty.add(folder);
  } catch {
    context.skip(folder === '' ? '.' : folder, 'unreadable');
  }
  return entries.sort((left, right) => compareText(left.name, right.name));
}

// The entries of a folder that can be looked up: their paths are short enough, and no other entry can have the same
// name as text.
function childrenIn(context: WalkContext, folder: string, real: string, budget: EntryBudget): Dirent[] {
  const entries = entriesIn(context, folder, real, budget);
  const short = entries.filter(({ name }) => childOf(folder, name).length <= context.limits.pathLength);
  if (short.length < entries.length) context.skip(folder === '' ? '.' : folder, 'path-too-long');
  return short.filter(({ name }) => {
    const isExact = !name.includes(REPLACED);
    if (!isExact) context.skip(childOf(folder, name), 'unreadable');
    return isExact;
  });
}

/** Records why a path was not checked, where the lookup says so; false where it names a file or a folder. */
export function skipped(context: WalkContext, file: string, found: Found): boolean {
  if (found.kind === 'missing') return true;
  if (!('real' in found)) context.skip(found.file, found.kind);
  else if (found.kind === 'other') context.skip(file, 'not-a-file');
  else return false;
  return true;
}

// Tells whether a real path in `root` is or lies below a `.git` folder. The path may hold a name in the letters of a
// link's text, so the file system is asked whether two names are one folder.
function gitCheck(root: string): (real: string) => boolean {
  // What `.git` is in each folder asked about. Never emptied: the caps on entries and on link names bound it, and
  // asking about every folder above each link again would take a hostile project too long.
  const known = new Map<string, string | undefined>();
  const identityOf = (place: string): string | undefined => {
    const stats = lstatSync(path.join(root, place), { bigint: true, throwIfNoEntry: false });
    return stats && `${String(stats.dev)}:${String(stats.ino)}`;
  };
  const gitIn = (folder: string): string | undefined => {
    if (known.has(folder)) return known.get(folder);
    const git = isInGit(folder) ? WITHIN_GIT : identityOf(path.join(folder, GIT_FOLDER));
    known.set(folder, git);
    return git;
  };
  const isInGit = (place: string): boolean => {
    if (place === '') return false;
    const git = gitIn(place.slice(0, Math.max(place.lastIndexOf(path.sep), 0)));
    return git === WITHIN_GIT || (git !== undefined && git === identityOf(place));
  };
  return (real) => isInGit(path.relative(root, real));
}

// The walk enters a link's target under its own name, unless that lies in `.git/`, where the walk never goes.
function checkEntry(context: WalkContext, file: string, isInGit: (real: string) => boolean): void {
  const found = context.locate(file);
  if (found.kind === 'dangling') return;
  if (found.kind === 'missing') context.skip(file, 'unreadable');
  else if (!skipped(context, file, found) && found.kind === 'folder') {
    try {
      if (isInGit(found.real)) context.skip(file, 'in-git');
    } catch {
      context.skip(file, 'unreadable');
    }
  }
}

/**
 * Walks the folder level by level and gives every folder it entered, `''` first. It enters every one but `.git/`,
 * dependencies included, follows no link, and records each link that leaves the folder, each entry that is no file,
 * folder or link, and where a cap stopped it. `meet` gets the path of every entry that is no folder.
 */
export function walkFolders(context: WalkContext, meet: (file: string) => void): string[] {
  const budget: EntryBudget = { left: context.limits.entries, over: false };
  const isInGit = gitCheck(context.root);
  const folders = [''];
  // An array grows while `for…of` reads it, so this is the queue as well as the answer.
  for (const folder of folders) {
    if (budget.over) break;
    const children = childrenIn(context, folder, path.join(context.root, folder), budget);
    const below = children.filter((entry) => entry.isDirectory() && entry.name !== GIT_FOLDER);
    if (levelOf(folder) < context.limits.depth) {
      for (const { name } of below) folders.push(childOf(folder, name));
    } else if (below.length > 0) context.skip(folder, 'too-deep');
    for (const entry of children) {
      if (entry.isDirectory()) continue;
      const file = childOf(folder, entry.name);
      meet(file);
      if (!entry.isFile()) checkEntry(context, file, isInGit);
    }
  }
  return folders;
}

/**
 * Gives what lies below a configuration folder, through links that stay inside the project, as Claude Code follows
 * them, or only what lies `directly` in it. A link back to a folder it is already in is not entered again. An entry it
 * cannot look up is recorded.
 */
export function entriesBelow(
  context: WalkContext,
  top: string,
  budget: EntryBudget,
  directly = false,
): InspectBelow {
  const files: string[] = [];
  const folders: string[] = [];
  const enter = (folder: string, real: string, over: readonly string[]): void => {
    if (budget.over) return;
    for (const { name } of childrenIn(context, folder, real, budget)) {
      const child = childOf(folder, name);
      const found = context.locate(child);
      if (found.kind === 'missing') context.skip(child, 'unreadable');
      else if (skipped(context, child, found)) continue;
      else if (found.kind === 'file') files.push(child);
      else if (found.kind === 'folder' && !over.includes(found.real)) {
        folders.push(child);
        if (directly) continue;
        if (over.length <= context.limits.depth) enter(child, found.real, [...over, found.real]);
        else context.skip(child, 'too-deep');
      }
    }
  };
  const found = context.locate(top);
  if (!skipped(context, top, found) && found.kind === 'folder') enter(top, found.real, [found.real]);
  return { files: files.sort(compareText), folders: folders.sort(compareText) };
}
