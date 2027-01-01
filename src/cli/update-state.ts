import { configPath } from '../core/config.js';
import { UsageError } from '../core/errors.js';
import { type Lock, lockFilePath } from '../core/lock.js';
import { rebuildLock } from '../core/lock-rebuild.js';
import { snapshotPaths } from '../core/plan.js';
import type { Snapshot } from '../core/plan-types.js';
import type { RenderTree } from '../core/render-tree.js';
import { withRenamedRemovals } from '../core/slash-skills.js';
import { assertRealStateFolders } from './backup.js';
import { type ExistingConfig, readExistingConfig } from './init-config.js';
import { blobNames, type ProjectLock, readProjectLock } from './install.js';
import { readSnapshot } from './project-files.js';
import {
  legacyFolderFiles,
  legacyPaths,
  refuseLegacyRestore,
  type StateFolder,
  stateFolder,
} from './update-legacy.js';
import type { UpdateRun } from './update-run.js';

/** What update reads from the kit's state folder: where it is, the config it renders from, and the lock as read. */
export interface UpdateState extends ProjectLock {
  readonly folder: StateFolder;
  readonly existing: ExistingConfig;
}

/** The project as update plans it: the lock, rebuilt when a git merge left conflict markers, and the snapshot. */
export interface UpdateProject {
  readonly lock: Lock | undefined;
  readonly snapshot: Snapshot;
  /** Every file in the legacy state, hook and rules folders while the state is under a legacy slug (ADR-0012). */
  readonly legacyFiles: readonly string[];
}

// The kit reads and writes its state only in real folders, a legacy one included.
function readFolder(run: UpdateRun): StateFolder {
  assertRealStateFolders(run.rootReal, run.brand);
  const folder = stateFolder(run.rootReal, run.brand);
  if (folder.legacy !== undefined) assertRealStateFolders(run.rootReal, folder.reading);
  if (run.flags.restore !== undefined) refuseLegacyRestore(folder);
  const reading = folder.reading.stateDir;
  for (const ignored of folder.ignored) {
    run.asking.report.warn(
      `${ignored} holds the kit's state under an earlier name, but update reads ${reading} and leaves ${ignored} as it is; delete it once you no longer need it`,
    );
  }
  return folder;
}

/**
 * Reads the config and the lock (ADR-0014) from the current state folder, else from the first legacy one that holds
 * either (ADR-0012). update renders from the config, so a missing one is a UsageError that says how to get it back;
 * a config or lock written by a newer kit throws, asking to upgrade, so nothing downgrades.
 */
export function readUpdateState(run: UpdateRun): UpdateState {
  const folder = readFolder(run);
  const existing = readExistingConfig(run.rootReal, folder.reading);
  if (existing === undefined) {
    const file = configPath(folder.reading);
    throw new UsageError({
      file,
      location: '',
      problem: 'is missing, so update has no config to render from',
      hint: `run ${run.brand.binName} init to set the project up, or restore ${file} from git`,
    });
  }
  return { folder, existing, ...readProjectLock(run.rootReal, run.kit, folder.reading) };
}

/** The lock the template values read: the lock as read, or the first readable side of a conflicted one. */
export function lockAsRead(state: UpdateState): Lock | undefined {
  const { read } = state;
  if (read === undefined) return undefined;
  return read.conflicted ? read.sides[0] : read.lock;
}

/**
 * Reads every path the plan needs, and the lock it plans with: a lock with git conflict markers is rebuilt from its
 * readable sides and the files as they are, with a warning that says so. A legacy install's plan also reads each
 * lock path's legacy sidecar and current name, and lists the files of its legacy folders (ADR-0012).
 */
export function readProject(run: UpdateRun, tree: RenderTree, state: UpdateState): UpdateProject {
  const { read, folder } = state;
  const { legacy, reading } = folder;
  const sides = read === undefined ? [] : read.conflicted ? read.sides : [read.lock];
  const extra = legacy === undefined ? [] : legacyPaths(sides, legacy, run.brand);
  const paths = new Set([...snapshotPaths(tree, sides, run.brand), ...extra]);
  const snapshot = readSnapshot(run.rootReal, [...paths]);
  const legacyFiles = legacy === undefined ? [] : legacyFolderFiles(run.rootReal, legacy);
  const isThere = (file: string): boolean => snapshot.get(file) !== undefined;
  if (read?.conflicted !== true) {
    return { lock: withRenamedRemovals(read?.lock, isThere), snapshot, legacyFiles };
  }
  run.asking.report.warn(
    `${lockFilePath(reading)} has git conflict markers, so update rebuilds it from its readable sides and the files as they are`,
  );
  const lock = rebuildLock(read.sides, snapshot, blobNames(run.rootReal, reading), reading);
  return { lock: withRenamedRemovals(lock, isThere), snapshot, legacyFiles };
}
