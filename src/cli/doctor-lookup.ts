import { readdirSync, type Stats } from 'node:fs';
import path from 'node:path';
import type { FolderListing, RealPath } from '../core/doctor/view.js';
import { compareText } from '../core/text.js';
import { isInside } from '../system/project.js';
import { linkTarget, lstatOrUndefined } from './project-files.js';

/** What a path names in the folder. */
export interface Located {
  readonly kind: RealPath['kind'];
  /** The absolute path with every link followed, or where the lookup stopped. */
  readonly real: string;
  /**
   * The absolute path with only the links of its folders followed.
   * Undefined for a path that leaves the folder, that no system can look up, or that goes on past a link out of it.
   */
  readonly own: string | undefined;
}

/** Looks paths up in one real folder, following a link only while its real path stays inside; opens no file. */
export interface Lookup {
  readonly locate: (relative: string) => Located;
  readonly listing: (relative: string) => FolderListing;
  /** The outermost folder between the root and this absolute path with a `.git`: a submodule or a nested repository. */
  readonly submoduleOver: (absolute: string) => string | undefined;
}

interface Folder {
  readonly listing: FolderListing;
  readonly names: ReadonlySet<string>;
}

type Step = Pick<Located, 'kind' | 'real'> & { readonly link: boolean };

// Linux takes no path of more bytes than this and macOS none over 1,024, so a longer one names nothing.
const MAX_PATH = 4096;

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
  const folders = new Map<string, Folder>();
  const folderAt = (absolute: string): Folder => {
    const known = folders.get(absolute);
    if (known !== undefined) return known;
    const listing = namesIn(absolute);
    const folder = { listing, names: new Set(listing.kind === 'listed' ? listing.names : []) };
    folders.set(absolute, folder);
    return folder;
  };
  const step = (folder: string, segment: string): Step => {
    const own = path.join(folder, segment);
    const { listing, names } = folderAt(folder);
    if (listing.kind === 'refused') return { kind: 'unreadable', real: own, link: false };
    return names.has(segment) ? stepTo(root, own) : { kind: 'missing', real: own, link: false };
  };
  const locate = (relative: string): Located => {
    if (relative.length > MAX_PATH || relative.includes('\0')) {
      return { kind: 'missing', real: root, own: undefined };
    }
    const segments = segmentsOf(relative);
    if (segments === undefined) return { kind: 'outside', real: root, own: undefined };
    let at: Located = { kind: 'folder', real: root, own: root };
    for (const [index, segment] of segments.entries()) {
      const { kind, real, link } = step(at.real, segment);
      const own = path.join(at.real, segment);
      const rest = segments.slice(index + 1).join('/');
      if (kind !== 'folder' && rest !== '') {
        const ended = kind === 'file' || kind === 'other' ? 'missing' : kind;
        return { kind: ended, real, own: link ? undefined : path.join(own, rest) };
      }
      at = { kind, real, own };
    }
    return at;
  };
  const listing = (relative: string): FolderListing => {
    const { kind, real } = locate(relative);
    if (kind === 'folder') return folderAt(real).listing;
    if (kind === 'unreadable') return { kind: 'refused' };
    return { kind: kind === 'outside' ? 'outside' : 'absent' };
  };
  const submoduleOver = (absolute: string): string | undefined => {
    const folder = path.dirname(absolute);
    if (folder === root || !isInside(root, folder)) return undefined;
    return submoduleOver(folder) ?? (folderAt(folder).names.has('.git') ? folder : undefined);
  };
  return { locate, listing, submoduleOver };
}
