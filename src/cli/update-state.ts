import { npxLine } from '../core/command-words.js';
import { configPath } from '../core/config.js';
import { UsageError } from '../core/errors.js';
import { firstLock, type Lock, lockFilePath, lockSides } from '../core/lock.js';
import { rebuildLock } from '../core/lock-rebuild.js';
import { snapshotPaths } from '../core/plan.js';
import type { Snapshot } from '../core/plan-types.js';
import type { RenderTree } from '../core/render-tree.js';
import { withRenamedRemovals } from '../core/slash-skills.js';
import { assertRealStateFolders } from './backup.js';
import { type ExistingConfig, readExistingConfig } from './project-config.js';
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
 * Reads the config and the lock from the state folder, which has to be a real one.
 * A missing config is a UsageError. A config or lock of a newer kit throws, so nothing downgrades (ADR-0014).
 */
export function readUpdateState(run: UpdateRun): UpdateState {
  const { rootReal, brand } = run;
  assertRealStateFolders(rootReal, brand);
  const existing = readExistingConfig(rootReal, brand);
  if (existing === undefined) {
    const file = configPath(brand);
    throw new UsageError({
      file,
      location: '',
      problem: 'is missing, so update has no config to render from',
      hint: `restore ${file} from git, or set the project up: run ${npxLine('setup')}`,
      run: [npxLine('setup')],
    });
  }
  return { existing, ...readProjectLock(rootReal, run.kit, brand) };
}

/** The lock the template values read: the lock as read, or the first readable side of a conflicted one. */
export function lockAsRead(state: UpdateState): Lock | undefined {
  return firstLock(state.read);
}

/**
 * Reads every path the plan needs, and the lock it plans with.
 * A lock with git's conflict markers is rebuilt from its readable sides and the files, with a warning.
 */
export function readProject(run: UpdateRun, tree: RenderTree, { read }: UpdateState): UpdateProject {
  const { rootReal, brand } = run;
  const snapshot = readSnapshot(rootReal, snapshotPaths(tree, lockSides(read), brand));
  const isThere = (file: string): boolean => snapshot.get(file) !== undefined;
  if (read?.conflicted !== true) return { lock: withRenamedRemovals(read?.lock, isThere), snapshot };
  run.asking.report.warn(
    `${lockFilePath(brand)} has git conflict markers, so update rebuilds it from its readable sides and the files as they are`,
  );
  const lock = rebuildLock(read.sides, snapshot, blobNames(rootReal, brand), brand);
  return { lock: withRenamedRemovals(lock, isThere), snapshot };
}
