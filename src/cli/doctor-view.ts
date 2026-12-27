import path from 'node:path';
import type { FolderAbove, FolderView, MemoryView, RealPath } from '../core/doctor/view.js';
import { MEMORY_FILE_BYTES } from '../core/memory-imports.js';
import { isInside, realOrUndefined, slashed } from '../hooks/runtime/project.js';
import { type Lookup, lookupIn } from './doctor-lookup.js';
import { ignoreAsker, walkProject } from './doctor-walk.js';
import { lstatOrUndefined, readFileBytes, STRICT_UTF8 } from './project-files.js';
import { foldersAbove } from './project-view.js';

const MEMORY_FILES: ReadonlySet<string> = new Set(['CLAUDE.md', '.claude/CLAUDE.md', 'CLAUDE.local.md']);
const MAX_ENTRIES = 50_000;

/** The user's home folder and Claude Code user folder, as real paths. */
interface PrivateFolders {
  readonly home: string;
  readonly user: string;
}

function privateFolders(home: string): PrivateFolders {
  const real = realOrUndefined(home) ?? path.resolve(home);
  return { home: real, user: realOrUndefined(path.join(home, '.claude')) ?? path.join(real, '.claude') };
}

// The home folder, a folder above it, or the Claude Code user folder: nothing is read from a view of one.
function isPrivate(root: string, { home, user }: PrivateFolders): boolean {
  return isInside(root, home) || root === user;
}

function attempt<T>(read: () => T | undefined): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

function realPath(root: string, lookup: Lookup, relative: string): RealPath {
  const { kind, real } = lookup.locate(relative);
  if (kind === 'missing' || kind === 'outside' || kind === 'unreadable') return { kind };
  return { kind, path: slashed(path.relative(root, real)) };
}

function folderView(
  root: string,
  lookup: Lookup,
  folders: PrivateFolders,
  serves: (file: string) => boolean,
): FolderView {
  const closed = isPrivate(root, folders);
  const readable = (file: string): string | undefined => {
    if (closed || !serves(file)) return undefined;
    const { kind, real } = lookup.locate(file);
    // Where ~/.claude is a link into a dotfiles repository, that repository's folder holds the user's own files.
    const personal = isInside(folders.user, real) && !isInside(folders.user, root);
    return kind === 'file' && !personal ? real : undefined;
  };
  const bytes = (file: string): Uint8Array | undefined => {
    const real = readable(file);
    return real === undefined ? undefined : attempt(() => readFileBytes(real, MEMORY_FILE_BYTES));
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

function folderAbove(folder: string, rootReal: string, folders: PrivateFolders): FolderAbove {
  return {
    ...folderView(folder, lookupIn(folder), folders, (file) => MEMORY_FILES.has(file)),
    project: slashed(path.relative(folder, rootReal)),
    home: folder === folders.home,
  };
}

// Git refuses a path that runs through a link, so it is asked about the path past the links.
function ignoredPaths(
  rootReal: string,
  lookup: Lookup,
  paths: readonly string[],
): ReadonlySet<string> | undefined {
  const asked = new Map<string, string>();
  for (const one of paths) {
    const { own } = lookup.locate(one);
    if (own !== undefined) asked.set(one, slashed(path.relative(rootReal, own)));
  }
  if (asked.size === 0) return new Set();
  const answer = ignoreAsker(rootReal)([...new Set(asked.values())]);
  if (answer === undefined) return undefined;
  const { ignored, inSubmodule } = answer;
  return new Set(
    [...asked].filter(([, own]) => ignored.has(own) || inSubmodule.has(own)).map(([one]) => one),
  );
}

/**
 * The project at `rootReal` as doctor's memory-file checks see it (#42). It writes nothing, starts no program but the
 * hardened git, opens regular files only, and reads nothing in the user's home folder or above it. Folder listings are
 * kept, so a view shows the project as it first met it; the walk stops after `maxEntries` entries.
 */
export function doctorView(rootReal: string, home: string, maxEntries = MAX_ENTRIES): MemoryView {
  const folders = privateFolders(home);
  const lookup = lookupIn(rootReal);
  let walked: ReturnType<typeof walkProject> | undefined;
  return {
    ...folderView(rootReal, lookup, folders, () => true),
    above: () => foldersAbove(rootReal).map((folder) => folderAbove(folder, rootReal, folders)),
    ignored: (paths) => ignoredPaths(rootReal, lookup, paths),
    walk: () => {
      walked ??= isPrivate(rootReal, folders)
        ? { files: [], capped: false, unread: [''] }
        : walkProject(rootReal, maxEntries);
      return walked;
    },
  };
}
