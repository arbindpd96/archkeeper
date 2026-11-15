import { configPath } from '../core/config.js';
import { UsageError } from '../core/errors.js';
import { type Lock, lockFilePath } from '../core/lock.js';
import { rebuildLock } from '../core/lock-rebuild.js';
import { snapshotPaths } from '../core/plan.js';
import type { Snapshot } from '../core/plan-types.js';
import type { RenderTree } from '../core/render-tree.js';
import { assertRealStateFolders } from './backup.js';
import { type ExistingConfig, readExistingConfig } from './init-config.js';
import { blobNames, type ProjectLock, readProjectLock } from './install.js';
import { readSnapshot } from './project-files.js';
import type { UpdateRun } from './update-run.js';

/** What update reads from the kit's state folder: the config it renders from, and the lock as read. */
export interface UpdateState extends ProjectLock {
  readonly existing: ExistingConfig;
}

/** The project as update plans it: the lock, rebuilt when a git merge left conflict markers, and the snapshot. */
export interface UpdateProject {
  readonly lock: Lock | undefined;
  readonly snapshot: Snapshot;
}

/**
 * Reads the config and the lock (ADR-0014). update renders from the config, so a missing one is a UsageError that
 * says how to get it back; a config or lock written by a newer kit throws, asking to upgrade, so nothing downgrades.
 */
export function readUpdateState(run: UpdateRun): UpdateState {
  assertRealStateFolders(run.rootReal, run.brand);
  const existing = readExistingConfig(run.rootReal, run.brand);
  if (existing === undefined) {
    throw new UsageError({
      file: configPath(run.brand),
      location: '',
      problem: 'is missing, so update has no config to render from',
      hint: `run ${run.brand.binName} init to set the project up, or restore ${configPath(run.brand)} from git`,
    });
  }
  return { existing, ...readProjectLock(run.rootReal, run.kit, run.brand) };
}

/** The lock the template values read: the lock as read, or the first readable side of a conflicted one. */
export function lockAsRead(state: UpdateState): Lock | undefined {
  const { read } = state;
  if (read === undefined) return undefined;
  return read.conflicted ? read.sides[0] : read.lock;
}

/**
 * Reads every path the plan needs, and the lock it plans with: a lock with git conflict markers is rebuilt from its
 * readable sides and the files as they are, with a warning that says so.
 */
export function readProject(run: UpdateRun, tree: RenderTree, state: UpdateState): UpdateProject {
  const { read } = state;
  const sides = read === undefined ? [] : read.conflicted ? read.sides : [read.lock];
  const snapshot = readSnapshot(run.rootReal, snapshotPaths(tree, sides, run.brand));
  if (read?.conflicted !== true) return { lock: read?.lock, snapshot };
  run.asking.report.warn(
    `${lockFilePath(run.brand)} has git conflict markers, so update rebuilds it from its readable sides and the files as they are`,
  );
  return { lock: rebuildLock(read.sides, snapshot, blobNames(run.rootReal, run.brand), run.brand), snapshot };
}
