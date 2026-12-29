import { lstatSync, readlinkSync } from 'node:fs';
import path from 'node:path';
import { isInside } from '../hooks/runtime/project.js';

interface Place {
  readonly kind: 'file' | 'folder' | 'other';
  readonly real: string;
}

/** What a path in the inspected folder names, with its real path, or why it names nothing that may be opened. */
export type Found =
  | Place
  | { readonly kind: 'missing' }
  | {
      readonly kind: 'outside' | 'dangling' | 'unreadable' | 'path-too-long';
      /** The path of the link or the entry where the lookup stopped. */
      readonly file: string;
    };

// As many links as Linux follows on one path; a loop ends here too.
const MAX_LINKS = 40;
const SEPARATOR = path.sep === '/' ? '/' : /[\\/]/;
const MISSING: Found = { kind: 'missing' };

// Asks the file system only about a path inside `root`. A folder above it is known to be real without asking.
function entryAt(root: string, absolute: string): Place['kind'] | 'link' | 'missing' | 'outside' {
  if (!isInside(root, absolute)) return isInside(absolute, root) ? 'folder' : 'outside';
  const stats = lstatSync(absolute, { throwIfNoEntry: false });
  if (stats === undefined) return 'missing';
  if (stats.isSymbolicLink()) return 'link';
  if (stats.isDirectory()) return 'folder';
  return stats.isFile() ? 'file' : 'other';
}

// Where a link's target starts, `''` for the link's own folder, and its names, the last one first.
function targetOf(link: string): { readonly start: string; readonly names: string[] } {
  const target = readlinkSync(link);
  const start = path.parse(target).root;
  const names = target.slice(start.length).split(SEPARATOR);
  return { start, names: names.filter((name) => name !== '' && name !== '.').reverse() };
}

// Goes on from the real folder `from` one name at a time, and stops where a link leaves `root`. `realpath` would look
// up a link's target wherever it is, and on Windows `\\host\share` opens a connection to a host the folder chose.
function follow(root: string, from: string, asked: string): Place | 'missing' | 'dangling' | 'outside' {
  const ahead = [asked];
  let at: Place = { kind: 'folder', real: from };
  let links = 0;
  for (let name = ahead.pop(); name !== undefined; name = ahead.pop()) {
    const next = path.join(at.real, name);
    const entry = at.kind === 'folder' ? entryAt(root, next) : 'missing';
    if (entry === 'outside') return entry;
    if (entry === 'missing' || links > MAX_LINKS) return links > 0 ? 'dangling' : 'missing';
    if (entry === 'link') {
      links += 1;
      const { start, names } = targetOf(next);
      if (start !== '') at = { kind: 'folder', real: start };
      ahead.push(...names);
    } else at = { kind: entry, real: next };
  }
  return isInside(root, at.real) ? at : 'outside';
}

function stepTo(root: string, folder: string, file: string): Found {
  try {
    const reached = follow(root, folder, file.slice(file.lastIndexOf('/') + 1));
    if (typeof reached !== 'string') return reached;
    return reached === 'missing' ? MISSING : { kind: reached, file };
  } catch {
    return { kind: 'unreadable', file };
  }
}

/**
 * Looks up paths in the real folder `root`, asking the file system for each name, so that it decides which names are
 * the same. It opens nothing, and asks about no path outside `root`. The folders on the way are kept.
 */
export function inspectLookup(root: string, maxPath: number): (relative: string) => Found {
  const folders = new Map<string, Found>([['', { kind: 'folder', real: root }]]);
  const folderAt = (relative: string): Found => {
    const known = folders.get(relative);
    if (known !== undefined) return known;
    const found = locate(relative);
    folders.set(relative, found);
    return found;
  };
  const locate = (relative: string): Found => {
    if (relative === '') return folderAt('');
    const parent = folderAt(relative.slice(0, Math.max(relative.lastIndexOf('/'), 0)));
    if (parent.kind === 'folder') return stepTo(root, parent.real, relative);
    return 'real' in parent ? MISSING : parent;
  };
  return (relative) =>
    relative.length > maxPath ? { kind: 'path-too-long', file: relative } : locate(relative);
}
