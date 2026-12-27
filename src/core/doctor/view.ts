import type { ProjectView } from '../stack-profile.js';

/**
 * What a path names once links are followed, each segment matched in its exact letter case. `path` is the real path
 * within the view's folder, `''` for the folder itself. `missing` covers a dangling link and a link loop, `outside` is
 * a link that leaves the folder, which is not followed, and `unreadable` is a path the system refuses to look up.
 */
export type RealPath =
  | { readonly kind: 'file' | 'folder' | 'other'; readonly path: string }
  | { readonly kind: 'missing' | 'outside' | 'unreadable' };

/**
 * The names in a folder, in a fixed order, or why there are none to give: nothing or no folder is there (`absent`), a
 * link on the way leaves the view's folder (`outside`), or the system refuses to list it (`refused`).
 */
export type FolderListing =
  | { readonly kind: 'listed'; readonly names: readonly string[] }
  | { readonly kind: 'absent' | 'outside' | 'refused' };

/** What a walk of the project met. A name that is not in `files` may still exist when it is capped or left some unread. */
export interface ProjectWalk {
  /** The regular files, by path; a link is neither followed nor listed. */
  readonly files: readonly string[];
  /** Whether it stopped at its cap on the entries it visits. */
  readonly capped: boolean;
  /** The folders it could not list or may not enter, by path. */
  readonly unread: readonly string[];
}

/**
 * How the memory-file checks read one folder: as {@link ProjectView}, but through links that stay inside it. No file
 * directly in the home folder, in `~/.claude` or in a folder above the home folder is ever read.
 */
export interface FolderView extends ProjectView {
  /** What `list` gives, or why it gives nothing, so that a folder no one can list never reads as an empty one. */
  readonly listing: (folder: string) => FolderListing;
  readonly real: (path: string) => RealPath;
  /** The size in bytes on disk of the file a path really names, or undefined when it names none that may be read. */
  readonly size: (file: string) => number | undefined;
  /**
   * The bytes of a file `read` may refuse, such as one that is not UTF-8, or undefined when it cannot be read or is
   * over the 4 MiB past which Claude Code skips a memory file; `read` stops there too.
   */
  readonly bytes: (file: string) => Uint8Array | undefined;
}

/**
 * A folder above the project, up to its git repository's root. `read`, `size` and `bytes` serve only its memory files,
 * `CLAUDE.md`, `.claude/CLAUDE.md` and `CLAUDE.local.md`, and none where {@link FolderView} reads none, though `listing`
 * and `real` still show that one is there.
 */
export interface FolderAbove extends FolderView {
  /** The project's path within this folder, such as `packages/app`. */
  readonly project: string;
  /** Whether it is the home folder, whose `.claude/CLAUDE.md` is the user's own memory file, not a project's. */
  readonly home: boolean;
}

/** The project as doctor's memory-file checks see it (#42), injected so that they stay pure and write nothing. */
export interface MemoryView extends FolderView {
  /** The folders above the project, nearest first. */
  readonly above: () => readonly FolderAbove[];
  /**
   * Which of these paths the repository's own ignore files ignore, or lie in a submodule, whose own files say; none
   * outside a repository, or undefined when git cannot be asked.
   */
  readonly ignored: (paths: readonly string[]) => ReadonlySet<string> | undefined;
  /**
   * Walks the project once, leaving out ignored folders, `.git`, the kit's state, dependencies and build output. Where
   * git cannot be asked it enters ignored folders too, and it enters a submodule's, which only its own files name.
   */
  readonly walk: () => ProjectWalk;
}
