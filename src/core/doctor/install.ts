import type { Lock } from '../lock.js';
import type { Ownable, PathState } from '../plan-types.js';
import type { RenderTree } from '../render-tree.js';
import type { SafetyGap } from '../safety-gaps.js';
import type { Told } from './finding.js';
import type { MemoryView } from './view.js';

/** A finding of the install checks, before git says whether its file is only on this machine. */
export type Found = Told & {
  readonly id: string;
  readonly file: string;
  readonly line: number | null;
};

/** How long git takes here only to start, in milliseconds, where that is too long for a self-test that starts it. */
export interface SlowGit {
  readonly gitMs: number;
}

/** Runs an installed hook's own samples: its exit code, null when it did not finish, or why it was not run. */
export type SelfTest = (script: string) => number | null | SlowGit;

/** The kit's install in a project as the install checks see it, read before they run so that they stay pure. */
export interface Install {
  readonly view: MemoryView;
  /** What is at a project path, through no link; what cannot be read is `other`. */
  readonly state: (path: string) => PathState | undefined;
  /** The lock as read, or an empty one when there is none. */
  readonly lock: Lock;
  /** The running kit's version. */
  readonly running: string;
  /** The kit's hook folder. */
  readonly hookDir: string;
  /** What the running kit writes in this project. */
  readonly tree: RenderTree;
  /** What a module of the kit could own; the lock is untrusted. */
  readonly ownable: Ownable;
  /** Why update keeps each hook script that the kit no longer writes. */
  readonly held: ReadonlyMap<string, string>;
  readonly gaps: readonly SafetyGap[];
  /** The installed hooks this project registers with `onFailure: "block"` (ADR-0023). */
  readonly refusing: ReadonlySet<string>;
  readonly selfTest: SelfTest;
}
