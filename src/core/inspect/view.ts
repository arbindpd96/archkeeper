import type { InspectLimits } from './limits.js';

/** Why a place in the folder was not read, or not read in full (ADR-0020, R3 to R5). */
export type NotCheckedReason =
  | 'outside'
  | 'dangling'
  | 'in-git'
  | 'not-a-file'
  | 'unreadable'
  | 'changed'
  | 'not-text'
  | 'file-too-large'
  | 'too-many-bytes'
  | 'too-many-entries'
  | 'too-many-links'
  | 'too-deep'
  | 'path-too-long';

/** A place the reader passed over. `file` is the folder's own text, not escaped yet, and `.` for the folder itself. */
export interface SkippedPlace {
  readonly file: string;
  readonly reason: NotCheckedReason;
}

/** A configuration file's text with any byte-order mark, or why there is none; `unchecked` is already recorded. */
export type InspectRead =
  { readonly kind: 'text'; readonly text: string } | { readonly kind: 'absent' | 'unchecked' };

/** The regular files and the folders below one folder, by path, in a fixed order. */
export interface InspectBelow {
  readonly files: readonly string[];
  readonly folders: readonly string[];
}

/**
 * An untrusted folder as `inspect` sees it, injected so that the checks stay pure. It follows a link only while that
 * leads to a place inside the folder, and whatever it could not read is in `notChecked`, never just missing. Paths are
 * relative, with `/`, and `''` is the folder itself. A caller asks for each name Claude Code knows and never compares
 * names from a listing, since some file systems open `.Claude` as `.claude`.
 */
export interface InspectView {
  /** Every folder the walk entered, each folder before those below it: any of them can hold a configuration. */
  readonly folders: readonly string[];
  /** Every file or link in those folders that Windows can start as `node`, in any letters. */
  readonly nodePrograms: readonly string[];
  /** Opens a file once: its text is kept, and its bytes count once towards the cap on all of them. */
  readonly read: (file: string) => InspectRead;
  /** What a path names, through links, without opening it: for a file that is only named. `unchecked` is recorded. */
  readonly kindOf: (path: string) => 'file' | 'folder' | 'absent' | 'unchecked';
  /** Whether a path is a regular file of `size` bytes and no part of it a link, which `read` would follow. */
  readonly isPlainFile: (file: string, size: number) => boolean;
  /** What lies below a configuration folder, through links, at any depth or `directly`; nothing where that is none. */
  readonly below: (folder: string, directly?: boolean) => InspectBelow;
  /** What the walk and every call so far left unchecked, by path. Ask for it last. */
  readonly notChecked: () => readonly SkippedPlace[];
}

/** Says in the kit's own words, with nothing from the folder, why a place was not checked. */
export function notCheckedProblem(reason: NotCheckedReason, limits: InspectLimits): string {
  const problems: Record<NotCheckedReason, string> = {
    outside: 'a link that leaves the folder was not followed',
    dangling: 'a link that leads to nothing',
    'in-git': 'a link into .git/, which is not looked at',
    'not-a-file': 'not a regular file, so it was not opened',
    unreadable: 'could not be read',
    changed: 'changed while it was read',
    'not-text': 'not UTF-8 text',
    'file-too-large': `larger than ${String(limits.fileBytes)} bytes`,
    'too-many-bytes': `configuration past ${String(limits.totalBytes)} bytes in all was not read`,
    'too-many-entries': `files and folders past the first ${String(limits.entries)} were not looked at`,
    'too-many-links': `links past ${String(limits.linkNames)} names in all were not followed`,
    'too-deep': `folders below level ${String(limits.depth)} were not walked`,
    'path-too-long': `a path longer than ${String(limits.pathLength)} characters was not followed`,
  };
  return problems[reason];
}
