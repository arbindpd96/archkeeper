import { lstatSync, readlinkSync } from 'node:fs';
import path from 'node:path';
import { STRICT_UTF8 } from '../core/doctor/memory-file.js';
import type { InspectLimits } from '../core/inspect/limits.js';
import { baseName, folderOf } from '../core/paths.js';
import { isInside } from '../system/project.js';

interface Place {
  readonly kind: 'file' | 'folder' | 'other';
  readonly real: string;
}

type Ended = 'outside' | 'dangling' | 'too-many-links' | 'unreadable';

/** What a path in the inspected folder names, with its real path, or why it names nothing that may be opened. */
export type Found =
  | Place
  | { readonly kind: 'missing' }
  | {
      readonly kind: Ended | 'path-too-long';
      /** The path of the link or the entry where the lookup stopped. */
      readonly file: string;
    };

interface Links {
  /** Names in link targets that may still be followed, in all lookups together. */
  namesLeft: number;
  readonly onWindows: boolean;
}

// As many links as Windows follows on one path, the most of any system; a loop ends here too.
const MAX_LINKS = 63;
// Callers ask for several names in one folder before the next, so older folders need not be kept.
const KEPT_FOLDERS = 1000;
const SEPARATOR = path.sep === '/' ? '/' : /[\\/]/;
const MISSING: Found = { kind: 'missing' };

// Asks the file system only about a path inside `root`. A folder above it is known to be real without asking.
function entryAt(root: string, absolute: string): Place['kind'] | 'link' | 'missing' | 'outside' {
  // `path.join` left no `..` in the path, so most are inside by their first letters, without the slower comparison.
  if (!absolute.startsWith(root + path.sep) && !isInside(root, absolute)) {
    return isInside(absolute, root) ? 'folder' : 'outside';
  }
  const stats = lstatSync(absolute, { throwIfNoEntry: false });
  if (stats === undefined) return 'missing';
  if (stats.isSymbolicLink()) return 'link';
  if (stats.isDirectory()) return 'folder';
  return stats.isFile() ? 'file' : 'other';
}

// The folder a link's target starts from, and its names, the last one first.
// Throws when the target is not UTF-8, since as text it would name another place.
function targetOf(link: string): { readonly from: string; readonly names: string[] } {
  const target = STRICT_UTF8.decode(readlinkSync(link, { encoding: 'buffer' }));
  const start = path.parse(target).root;
  const names = target.slice(start.length).split(SEPARATOR);
  const kept = names.filter((name) => name !== '' && name !== '.').reverse();
  return { from: start === '' ? path.dirname(link) : start, names: kept };
}

// Whether `..` comes after a name; the last name stands first in `names`.
// Windows may drop both before it looks, which leads elsewhere when the name is a link.
function goesBackUp(names: readonly string[]): boolean {
  return names.some((name, index) => name !== '..' && names[index - 1] === '..');
}

// Why a link's target is not followed, or undefined when it is; its names then count.
function refusal(names: readonly string[], budget: Links): Ended | undefined {
  if (budget.onWindows && goesBackUp(names)) return 'unreadable';
  budget.namesLeft -= names.length;
  return budget.namesLeft < 0 ? 'too-many-links' : undefined;
}

// Goes on from the real folder `from` one name at a time, and stops where a link leaves `root`.
// `realpath` would look up a link's target wherever it is. On Windows, `\\host\share` connects to a host the folder chose.
function follow(root: string, from: string, asked: string, budget: Links): Place | Ended | 'missing' {
  const ahead = [asked];
  let at: Place = { kind: 'folder', real: from };
  let links = 0;
  for (let name = ahead.pop(); name !== undefined; name = ahead.pop()) {
    const next = path.join(at.real, name);
    const entry = at.kind === 'folder' ? entryAt(root, next) : 'missing';
    if (entry === 'outside') return entry;
    if (entry === 'missing') return links > 0 ? 'dangling' : 'missing';
    if (entry === 'link') {
      links += 1;
      if (links > MAX_LINKS) return 'unreadable';
      const target = targetOf(next);
      const refused = refusal(target.names, budget);
      if (refused !== undefined) return refused;
      at = { kind: 'folder', real: target.from };
      ahead.push(...target.names);
    } else at = { kind: entry, real: next };
  }
  return isInside(root, at.real) ? at : 'outside';
}

/**
 * Looks up paths in the real folder `root`, without opening anything or asking about a path outside it.
 * It asks the file system for each name, since only that knows which names are the same.
 * `empty` holds the folders that were read to their end and hold nothing, so nothing is asked about those.
 */
export function inspectLookup(
  root: string,
  limits: InspectLimits,
  onWindows = process.platform === 'win32',
  empty: ReadonlySet<string> = new Set(),
): (relative: string) => Found {
  const budget: Links = { namesLeft: limits.linkNames, onWindows };
  const folders = new Map<string, Found>();
  const stepTo = (folder: string, file: string): Found => {
    try {
      const reached = follow(root, folder, baseName(file), budget);
      if (typeof reached !== 'string') return reached;
      return reached === 'missing' ? MISSING : { kind: reached, file };
    } catch {
      return { kind: 'unreadable', file };
    }
  };
  const folderAt = (relative: string): Found => {
    const known = folders.get(relative);
    if (known !== undefined) return known;
    const found = locate(relative);
    if (folders.size >= KEPT_FOLDERS) folders.clear();
    folders.set(relative, found);
    return found;
  };
  const locate = (relative: string): Found => {
    if (relative === '') return { kind: 'folder', real: root };
    const above = folderOf(relative);
    if (empty.has(above)) return MISSING;
    const parent = folderAt(above);
    if (parent.kind === 'folder') return stepTo(parent.real, relative);
    return 'real' in parent ? MISSING : parent;
  };
  return (relative) =>
    relative.length > limits.pathLength ? { kind: 'path-too-long', file: relative } : locate(relative);
}
