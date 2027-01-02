import type { BlocksJob } from './blocks-job.js';
import type { Brand } from './brand.js';
import type { FileJob } from './file-plan.js';
import type { JsonJob } from './json-plan.js';
import { type Lock, removalKey } from './lock.js';
import { SETTINGS_FILE } from './manifest-schema.js';
import type { PathMerge } from './merge3/merge-step.js';
import type { Ownership, ScriptState, Snapshot } from './plan-types.js';
import { isRenderedBlock, isRenderedFile, isRenderedJson, type RenderTree } from './render-tree.js';
import { sidecarPath } from './sidecar.js';
import type { Ignored } from './uninstall-ignore.js';

/** What an install plan knows while it decides each path. */
export interface Planning {
  readonly tree: RenderTree;
  readonly snapshot: Snapshot;
  readonly lock: Lock;
  readonly brand: Brand;
  readonly ownership: Ownership;
  readonly held: ReadonlyMap<string, string>;
  readonly ignored: Ignored;
  /** The registrations in the settings that stay although the kit no longer writes them. */
  readonly goesOn: ReadonlySet<string>;
  /** The `removalKey` of each entry of the lock's `removed[]`. */
  readonly removed: ReadonlySet<string>;
  readonly merge: (path: string) => PathMerge | undefined;
  /** What a hook script holds once the plan is applied, known once the owned files are planned. */
  readonly script: (path: string) => ScriptState;
  /** Each rendered path by its folded form, to find lock paths that name the same file on macOS and Windows. */
  readonly folded: ReadonlyMap<string, string>;
}

/** What the blocks planner needs to know about a path. */
export function blocksJob(input: Planning, path: string): BlocksJob {
  const { tree, snapshot, lock, brand, ownership, removed } = input;
  return {
    path,
    entries: (tree.get(path) ?? []).filter(isRenderedBlock),
    state: snapshot.get(path),
    sidecar: snapshot.get(sidecarPath(path, brand)),
    lock: lock.blocks.get(path),
    isRemoved: (blockId) => removed.has(removalKey({ path, blockId })),
    ownable: ownership.owns,
    ignored: input.ignored,
    merge: input.merge(path),
    brand,
  };
}

/** What the JSON planner needs to know about a path. */
export function jsonJob(input: Planning, path: string): JsonJob {
  const { tree, snapshot, lock, brand, ownership, removed } = input;
  return {
    path,
    entries: (tree.get(path) ?? []).filter(isRenderedJson),
    state: snapshot.get(path),
    sidecar: snapshot.get(sidecarPath(path, brand)),
    lock: lock.json.get(path),
    isRemoved: (key) => removed.has(removalKey({ path, key })),
    ownable: ownership.owns,
    script: input.script,
    goesOn: (key) => path === SETTINGS_FILE && input.goesOn.has(key),
    brand,
  };
}

/** What the planner of whole files needs to know about a path. */
export function fileJob(input: Planning, path: string): FileJob {
  const { tree, snapshot, lock, brand, ownership, removed } = input;
  return {
    path,
    entry: tree.get(path)?.find(isRenderedFile),
    state: snapshot.get(path),
    sidecar: snapshot.get(sidecarPath(path, brand)),
    lock: lock.files.get(path),
    removed: removed.has(removalKey({ path })),
    ownable: ownership.owns(path),
    createOnly: ownership.isCreateOnly(path),
    held: input.held.get(path),
    merge: input.merge(path),
    brand,
  };
}
