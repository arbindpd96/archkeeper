import type { Brand } from './brand.js';
import type { BlockEntry } from './lock.js';
import type { PathMerge } from './merge3/merge-step.js';
import type { Ownable, PathState } from './plan-types.js';
import type { RenderedBlock } from './render-tree.js';
import type { Ignored } from './uninstall-ignore.js';

/** Everything the planner knows about one blocks path. */
export interface BlocksJob {
  readonly path: string;
  readonly entries: readonly RenderedBlock[];
  readonly state: PathState | undefined;
  readonly sidecar: PathState | undefined;
  readonly lock: ReadonlyMap<string, BlockEntry> | undefined;
  readonly isRemoved: (blockId: string) => boolean;
  readonly ownable: Ownable;
  /** The files the project holds that a `.gitignore` block may name: a block that ignores one stays. */
  readonly ignored?: Ignored;
  /** What to merge a changed block with; without it, the kit version goes to the file's sidecar. */
  readonly merge?: PathMerge | undefined;
  readonly brand: Brand;
}
