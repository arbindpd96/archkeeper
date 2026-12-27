import { readdirSync, type Stats } from 'node:fs';
import path from 'node:path';
import type { FolderListing, RealPath } from '../core/doctor/view.js';
import { compareText } from '../core/text.js';
import { isInside } from '../hooks/runtime/project.js';
import { linkTarget, lstatOrUndefined } from './project-files.js';

/** What a path names, with its absolute real path, and its own absolute path past every folder link on its way. */
export interface Located {
  readonly kind: RealPath['kind'];
  readonly real: string;
  /** Undefined for a path that is written as leaving the folder. */
  readonly own: string | undefined;
}

/** Looks paths up in one real folder, following a link only while its real path stays inside; opens no file. */
export interface Lookup {
  readonly locate: (relative: string) => Located;
  readonly listing: (relative: string) => FolderListing;
}

type Step = Pick<Located, 'kind' | 'real'> & { readonly link: boolean };

function kindOf(stats: Stats): 'file' | 'folder' | 'other' {
  if (stats.isDirectory()) return 'folder';
  return stats.isFile() ? 'file' : 'other';
}

function namesIn(absolute: string): FolderListing {
  try {
    return { kind: 'listed', names: readdirSync(absolute).sort(compareText) };
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    return { kind: code === 'ENOENT' || code === 'ENOTDIR' ? 'absent' : 'refused' };
  }
}

function stepTo(root: string, own: string): Step {
  let link = false;
  try {
    const stats = lstatOrUndefined(own);
    if (stats === undefined) return { kind: 'missing', real: own, link };
    link = stats.isSymbolicLink();
    if (!link) return { kind: kindOf(stats), real: own, link };
    const real = linkTarget(own);
    if (real === undefined) return { kind: 'missing', real: own, link };
    if (!isInside(root, real)) return { kind: 'outside', real: own, link };
    const target = lstatOrUndefined(real);
    return { kind: target === undefined ? 'missing' : kindOf(target), real, link };
  } catch {
    return { kind: 'unreadable', real: own, link };
  }
}

// A relative path's segments, or undefined when it is written as leaving the folder.
function segmentsOf(relative: string): string[] | undefined {
  const normal = path.posix.normalize(relative);
  if (path.isAbsolute(normal) || normal === '..' || normal.startsWith('../')) return undefined;
  return normal.split('/').filter((segment) => segment !== '' && segment !== '.');
}

/** A {@link Lookup} in the real folder `root`, which lists each folder at most once. */
export function lookupIn(root: string): Lookup {
  const listings = new Map<string, FolderListing>();
  const listed = (absolute: string): FolderListing => {
    const known = listings.get(absolute) ?? namesIn(absolute);
    listings.set(absolute, known);
    return known;
  };
  const step = (folder: string, segment: string): Step => {
    const own = path.join(folder, segment);
    const listing = listed(folder);
    if (listing.kind === 'refused') return { kind: 'unreadable', real: own, link: false };
    const named = listing.kind === 'listed' && listing.names.includes(segment);
    return named ? stepTo(root, own) : { kind: 'missing', real: own, link: false };
  };
  const locate = (relative: string): Located => {
    const segments = segmentsOf(relative);
    if (segments === undefined) return { kind: 'outside', real: root, own: undefined };
    let at: Located = { kind: 'folder', real: root, own: root };
    for (const [index, segment] of segments.entries()) {
      const { kind, real, link } = step(at.real, segment);
      const rest = segments.slice(index + 1);
      const own = path.join(at.real, segment);
      if (kind !== 'folder' && rest.length > 0) {
        const ended = kind === 'file' || kind === 'other' ? 'missing' : kind;
        return { kind: ended, real, own: link ? own : path.join(own, ...rest) };
      }
      at = { kind, real, own };
    }
    return at;
  };
  const listing = (relative: string): FolderListing => {
    const { kind, real } = locate(relative);
    if (kind === 'folder') return listed(real);
    if (kind === 'unreadable') return { kind: 'refused' };
    return { kind: kind === 'outside' ? 'outside' : 'absent' };
  };
  return { locate, listing };
}
