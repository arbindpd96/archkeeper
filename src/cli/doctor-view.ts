import { type BigIntStats, lstatSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  type FolderAbove,
  type FolderView,
  type IgnoreAnswer,
  MEMORY_FILES,
  type MemoryView,
  type ProjectWalk,
  type RealPath,
} from '../core/doctor/view.js';
import { MEMORY_FILE_BYTES } from '../core/memory-imports.js';
import { realOrUndefined } from '../hooks/runtime/project.js';
import { type Lookup, lookupIn } from './doctor-lookup.js';
import { type AskIgnored, ignoreAsker, walkProject } from './doctor-walk.js';
import { lstatOrUndefined, readFileBytes, STRICT_UTF8 } from './project-files.js';
import { foldersAbove } from './project-view.js';

const SERVED: ReadonlySet<string> = new Set(MEMORY_FILES);
const MAX_ENTRIES = 50_000;

/** The user's home folder and Claude Code user folder, by real path and by {@link identityOf}. */
interface PrivateFolders {
  readonly home: ReadonlySet<string>;
  readonly user: ReadonlySet<string>;
  /** Both folders and every folder above the home folder. */
  readonly closed: ReadonlySet<string>;
}

// The device and inode of a folder, since two real paths can name one: macOS shows /Users under /System/Volumes/Data.
function identityOf(folder: string): string {
  const stats = attempt(() => statSync(folder, { bigint: true }));
  return stats === undefined ? folder : `${String(stats.dev)}:${String(stats.ino)}`;
}

function namesOf(folder: string): string[] {
  return [folder, identityOf(folder)];
}

function isOneOf(folder: string, known: ReadonlySet<string>): boolean {
  return namesOf(folder).some((name) => known.has(name));
}

function withFoldersAbove(folder: string): string[] {
  const parent = path.dirname(folder);
  return parent === folder ? [folder] : [folder, ...withFoldersAbove(parent)];
}

function privateFolders(home: string): PrivateFolders {
  const real = realOrUndefined(home) ?? path.resolve(home);
  const user = realOrUndefined(path.join(home, '.claude')) ?? path.join(real, '.claude');
  const closed = [user, ...withFoldersAbove(real)].flatMap(namesOf);
  return { home: new Set(namesOf(real)), user: new Set(namesOf(user)), closed: new Set(closed) };
}

// Where ~/.claude is a link into a dotfiles repository, that repository's folder holds the user's own files.
function isPersonal(root: string, file: string, { user }: PrivateFolders): boolean {
  const folders = withFoldersAbove(path.dirname(file));
  return folders.slice(0, folders.indexOf(root)).some((folder) => isOneOf(folder, user));
}

/** Whether a folder is `top` or lies below it, whichever real paths name the two. */
export function isAtOrBelow(folder: string, top: string): boolean {
  const known = new Set(namesOf(top));
  return withFoldersAbove(folder).some((one) => isOneOf(one, known));
}

/** Whether a folder, by its real path, is `~/.claude` or below it, where the files are the user's own. */
export function isInUserFolder(rootReal: string, home: string): boolean {
  const { user } = privateFolders(home);
  return withFoldersAbove(rootReal).some((folder) => isOneOf(folder, user));
}

function attempt<T>(read: () => T | undefined): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

function relativeTo(root: string, absolute: string): string {
  return path.relative(root, absolute).split(path.sep).join('/');
}

/**
 * Whether the path still leads to the file that was opened, and not through a folder swapped for a link meanwhile. File
 * numbers are 64 bits wide on Windows, where two files can share one once it is rounded to a number.
 */
export function stillAt(real: string, opened: BigIntStats): boolean {
  const now = lstatSync(real, { bigint: true, throwIfNoEntry: false });
  return now?.ino === opened.ino && now.dev === opened.dev && realOrUndefined(real) === real;
}

function realPath(root: string, lookup: Lookup, relative: string): RealPath {
  const { kind, real } = lookup.locate(relative);
  if (kind === 'missing' || kind === 'outside' || kind === 'unreadable') return { kind };
  return { kind, path: relativeTo(root, real) };
}

function folderView(
  root: string,
  lookup: Lookup,
  folders: PrivateFolders,
  serves: (file: string) => boolean,
): FolderView {
  const readable = (file: string): string | undefined => {
    if (!serves(file)) return undefined;
    const { kind, real } = lookup.locate(file);
    return kind === 'file' && !isPersonal(root, real, folders) ? real : undefined;
  };
  const bytes = (file: string): Uint8Array | undefined => {
    const real = readable(file);
    if (real === undefined) return undefined;
    return attempt(() => readFileBytes(real, MEMORY_FILE_BYTES, (opened) => stillAt(real, opened)));
  };
  return {
    list: (folder) => {
      const listing = lookup.listing(folder);
      return listing.kind === 'listed' ? listing.names : [];
    },
    listing: lookup.listing,
    real: (relative) => realPath(root, lookup, relative),
    size: (file) => {
      const real = readable(file);
      return real === undefined ? undefined : attempt(() => lstatOrUndefined(real)?.size);
    },
    bytes,
    read: (file) => {
      const content = bytes(file);
      return content && attempt(() => STRICT_UTF8.decode(content));
    },
  };
}

// Every folder above a private one is above the home folder too, by whichever real path the project was reached.
function foldersOver(rootReal: string, folders: PrivateFolders): FolderAbove[] {
  let closed = false;
  return foldersAbove(rootReal).map((folder) => {
    closed ||= isOneOf(folder, folders.closed);
    const serves = closed ? () => false : (file: string) => SERVED.has(file);
    return {
      ...folderView(folder, lookupIn(folder), folders, serves),
      project: relativeTo(folder, rootReal),
      home: isOneOf(folder, folders.home),
    };
  });
}

// Git refuses a path that runs through a link, so it is asked about the path past the links. It refuses one in a
// submodule too, so there it is asked about the submodule, which it may ignore whole, as it does a clone in tmp/.
function sortedOut(
  rootReal: string,
  lookup: Lookup,
  ask: AskIgnored,
  paths: readonly string[],
): IgnoreAnswer {
  const answer = {
    ignored: new Set<string>(),
    inSubmodule: new Set<string>(),
    unanswered: new Set<string>(),
  };
  const asked = new Map<string, { readonly of: string; readonly nested: boolean }>();
  for (const one of paths) {
    const { own } = lookup.locate(one);
    const submodule = own === undefined ? undefined : lookup.submoduleOver(own);
    if (own === undefined) answer.unanswered.add(one);
    else asked.set(one, { of: relativeTo(rootReal, submodule ?? own), nested: submodule !== undefined });
  }
  const said = ask([...new Set([...asked.values()].map((question) => question.of))]);
  for (const [one, { of, nested }] of asked) {
    if (said.ignored.has(of)) answer.ignored.add(one);
    else if (said.unanswered.has(of)) answer.unanswered.add(one);
    else if (nested || said.inSubmodule.has(of)) answer.inSubmodule.add(one);
  }
  return answer;
}

/**
 * The project at `rootReal` as doctor's memory-file checks see it (#42). It writes nothing, starts no program but the
 * hardened git, opens regular files only, and reads nothing in the user's home folder or above it. Folder listings are
 * kept, so a view shows the project as it first met it; git has 5 seconds in all from its first use, and the walk stops
 * after `maxEntries` entries.
 */
export function doctorView(rootReal: string, home: string, maxEntries = MAX_ENTRIES): MemoryView {
  const folders = privateFolders(home);
  const lookup = lookupIn(rootReal);
  const closed = isOneOf(rootReal, folders.closed);
  let asker: AskIgnored | undefined;
  let walked: ProjectWalk | undefined;
  const ask: AskIgnored = (paths) => {
    asker ??= ignoreAsker(rootReal);
    return asker(paths);
  };
  return {
    ...folderView(rootReal, lookup, folders, () => !closed),
    above: () => foldersOver(rootReal, folders),
    ignored: (paths) => sortedOut(rootReal, lookup, ask, paths),
    walk: () => {
      walked ??= closed ? { files: [], capped: false, unread: [''] } : walkProject(rootReal, ask, maxEntries);
      return walked;
    },
  };
}
