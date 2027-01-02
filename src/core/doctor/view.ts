import type { ProjectView } from '../stack-profile.js';

/** The memory files Claude Code loads from a folder at launch, in load order (reference §2.1). */
export const MEMORY_FILES = ['CLAUDE.md', '.claude/CLAUDE.md', 'CLAUDE.local.md'] as const;

/** The files Claude Code reads by itself only where no {@link MEMORY_FILES} exist in the project or above it. */
export const AGENTS_FILES = ['AGENTS.md', '.claude/AGENTS.md'] as const;

/** What a path names once links are followed, each segment matched in its exact letter case. */
export type RealPath =
  | {
      readonly kind: 'file' | 'folder' | 'other';
      /** The real path within the view's folder, `''` for the folder itself. */
      readonly path: string;
    }
  | {
      /**
       * `missing` covers a dangling link and a link loop, and `unreadable` is what the system refuses to look up.
       * `outside` is a link that leaves the folder, which is not followed.
       */
      readonly kind: 'missing' | 'outside' | 'unreadable';
    };

/** The names in a folder, in a fixed order, or why there are none to give. */
export type FolderListing =
  | { readonly kind: 'listed'; readonly names: readonly string[] }
  | {
      /**
       * `absent` means that no folder is there, and `refused` that the system does not list it.
       * `outside` means that a link on the way leaves the view's folder.
       */
      readonly kind: 'absent' | 'outside' | 'refused';
    };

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
 * How the memory-file checks read one folder: as {@link ProjectView}, but through links that stay inside it.
 * No file directly in the home folder, in `~/.claude` or in a folder above the home folder is ever read.
 */
export interface FolderView extends ProjectView {
  /** What `list` gives, or why it gives nothing, so that a folder no one can list never reads as an empty one. */
  readonly listing: (folder: string) => FolderListing;
  readonly real: (path: string) => RealPath;
  /** The size in bytes on disk of the file a path really names, or undefined when it names none that may be read. */
  readonly size: (file: string) => number | undefined;
  /**
   * The bytes of a file, also of one that `read` refuses because it is not UTF-8.
   * Undefined when it cannot be read or is over 4 MiB, past which Claude Code skips a memory file. `read` stops there too.
   */
  readonly bytes: (file: string) => Uint8Array | undefined;
}

/**
 * A folder above the project, up to its git repository's root.
 * `read`, `size` and `bytes` serve only its {@link MEMORY_FILES}, and none where {@link FolderView} reads none.
 * `listing` and `real` still show that one is there.
 */
export interface FolderAbove extends FolderView {
  /** The project's path within this folder, such as `packages/app`. */
  readonly project: string;
  /** Whether it is the home folder, whose `.claude/CLAUDE.md` is the user's own memory file, not a project's. */
  readonly home: boolean;
}

/**
 * What git says of the paths it was asked about. A path in no set is one the repository does not ignore.
 * One that is `unanswered` must never be reported as if it were ignored or not.
 */
export interface IgnoreAnswer {
  /** Ignored by the repository's own ignore files, so only this machine has it. */
  readonly ignored: ReadonlySet<string>;
  /** In a submodule or a nested repository that is not ignored whole: it is shared, but its own files say what is ignored. */
  readonly inSubmodule: ReadonlySet<string>;
  /**
   * Git could not be asked, refused the path or ran out of time.
   * Or the path is none that can be asked about, as it leaves the project or goes on past a link out of it.
   */
  readonly unanswered: ReadonlySet<string>;
}

/** The project as doctor's memory-file checks see it, injected so that they stay pure and write nothing. */
export interface MemoryView extends FolderView {
  /** The folders above the project, nearest first. */
  readonly above: () => readonly FolderAbove[];
  /**
   * Sorts out paths by git's ignore rules.
   * Every call starts git, which takes as long for one path as for many, so gather the paths and ask once.
   */
  readonly ignored: (paths: readonly string[]) => IgnoreAnswer;
  /**
   * Walks the project once, without ignored folders, `.git`, the kit's state, dependencies and build output.
   * It does enter ignored folders in a submodule, whose own files name them, and wherever git cannot be asked.
   */
  readonly walk: () => ProjectWalk;
}
