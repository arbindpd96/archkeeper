import type { ProjectView } from '../stack-profile.js';

/**
 * What a path names once links are followed, each segment matched in its exact letter case. `path` is the real path
 * within the view's folder, `''` for the folder itself. A dangling link is `missing`, `outside` is a link that
 * leaves the folder, which is not followed, and `unreadable` is a path the system refuses to look up.
 */
export type RealPath =
  | { readonly kind: 'file' | 'folder' | 'other'; readonly path: string }
  | { readonly kind: 'missing' | 'outside' | 'unreadable' };

/** The project files a walk met, by path, and whether it stopped at its cap, so that a file may be left out. */
export interface ProjectWalk {
  readonly files: readonly string[];
  readonly capped: boolean;
}

/** How the memory-file checks read one folder: as {@link ProjectView}, but through links that stay inside it. */
export interface FolderView extends ProjectView {
  readonly real: (path: string) => RealPath;
  /** The size in bytes on disk of the file a path really names, or undefined when it names none that can be read. */
  readonly size: (file: string) => number | undefined;
  /** The bytes of a file `read` may refuse, such as one that is not UTF-8, or undefined when it cannot be read. */
  readonly bytes: (file: string) => Uint8Array | undefined;
}

/**
 * A folder above the project, up to its git repository's root. In the home folder or above it, `list` still names
 * the files, but `read`, `size` and `bytes` give undefined for every one.
 */
export interface FolderAbove extends FolderView {
  /** The project's path within this folder, such as `packages/app`. */
  readonly project: string;
}

/** The project as doctor's memory-file checks see it (#42), injected so that they stay pure and write nothing. */
export interface MemoryView extends FolderView {
  /** The folders above the project, nearest first. */
  readonly above: () => readonly FolderAbove[];
  /** Which of these paths the repository's own ignore files ignore, or undefined when git cannot be asked. */
  readonly ignored: (paths: readonly string[]) => ReadonlySet<string> | undefined;
  /** Walks the project's files, leaving out ignored folders, `.git`, `node_modules` and build output, up to a cap. */
  readonly walk: () => ProjectWalk;
}
