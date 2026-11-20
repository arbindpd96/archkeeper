import path from 'node:path';
import { LockError, UsageError } from '../core/errors.js';
import { type Lock, lockFilePath } from '../core/lock.js';
import { rebuildLock } from '../core/lock-rebuild.js';
import type { Ownable, Snapshot } from '../core/plan-types.js';
import { ignoreTargets } from '../core/uninstall-ignore.js';
import { kitFolders, type UninstallInput } from '../core/uninstall-plan.js';
import { uninstallSnapshotPaths } from '../core/uninstall-sidecar.js';
import { assertRealStateFolders, backupsFolder } from './backup.js';
import type { InitRun } from './init-run.js';
import { blobNames, readProjectLock } from './install.js';
import { lstatOrUndefined, readSnapshot, regularFiles } from './project-files.js';
import { type StateFolder, stateFolder } from './update-legacy.js';

/** The flags of `uninstall` itself (#41); the global ones come from the session. */
export interface UninstallFlags {
  readonly dryRun?: boolean;
  /** Also remove the kit files, blocks and entries the user changed, after a question that `--yes` answers. */
  readonly force?: boolean;
  readonly verbose?: boolean;
}

/** One run of `uninstall`: init's run shape with uninstall's flags. */
export interface UninstallRun extends Omit<InitRun, 'flags'> {
  readonly flags: UninstallFlags;
}

/** What the catalog could own, and which of those paths are create-only docs. */
export interface UninstallCatalog {
  readonly ownable: Ownable;
  readonly createOnly: (path: string) => boolean;
}

/** What uninstall plans from, and the sha256 of the lock as read, which the apply expects unchanged. */
export interface UninstallState {
  readonly input: UninstallInput;
  readonly hash: string;
}

const SOURCE = 'read for uninstall';

function missingLock(run: UninstallRun, folder: StateFolder): UsageError {
  const { brand } = run;
  if (folder.legacy !== undefined) {
    return new UsageError({
      file: folder.legacy.stateDir,
      location: '',
      problem: "holds the kit's state under an earlier name of the kit, which uninstall does not read",
      hint: `run ${brand.binName} update first, which moves it to ${brand.stateDir}, then uninstall`,
    });
  }
  const file = lockFilePath(brand);
  return new UsageError({
    file,
    location: '',
    problem: 'is missing, so uninstall cannot tell what the kit wrote',
    hint: `restore ${file} from git; without one, the kit is not set up here`,
  });
}

function rebuilt(run: UninstallRun, sides: readonly Lock[], snapshot: Snapshot): Lock {
  const file = lockFilePath(run.brand);
  run.asking.report.warn(
    `${file} has git conflict markers, so uninstall rebuilds it from its readable sides and the files as they are`,
  );
  const lock = rebuildLock(sides, snapshot, blobNames(run.rootReal, run.brand), run.brand);
  if (lock !== undefined) return lock;
  throw new LockError({
    file,
    location: '',
    problem:
      'has git conflict markers and no side the kit can read, so uninstall cannot tell what the kit wrote',
    hint: `restore ${file} from git, or resolve the conflict by hand, and run uninstall again`,
  });
}

/**
 * Reads what uninstall plans from (#41, ADR-0014): the lock, refused when a newer kit wrote it and rebuilt with a
 * warning when a git merge left conflict markers in it, each path it lists with its sidecar, the files the kit's
 * `.gitignore` blocks name that exist, every file of the state folder but the backups, and every file of the kit's
 * own folders. Only the current state folder is read: a project whose state is under an earlier name of the kit is
 * told to run update first, and a missing lock is a UsageError.
 */
export function readUninstallState(run: UninstallRun, catalog: UninstallCatalog): UninstallState {
  const { rootReal, brand } = run;
  assertRealStateFolders(rootReal, brand);
  const folder = stateFolder(rootReal, brand);
  const { read, hash } = readProjectLock(rootReal, run.kit, brand);
  if (read === undefined || hash === null) throw missingLock(run, folder);
  for (const ignored of folder.ignored) {
    run.asking.report.warn(
      `${ignored} holds the kit's state under an earlier name, which uninstall leaves as it is; delete it once you no longer need it`,
    );
  }
  const sides = read.conflicted ? read.sides : [read.lock];
  const snapshot = readSnapshot(rootReal, uninstallSnapshotPaths(sides, brand));
  const lock = read.conflicted ? rebuilt(run, read.sides, snapshot) : read.lock;
  const backups = backupsFolder(brand);
  const state = regularFiles(rootReal, brand.stateDir, SOURCE, (inner) => inner === backups);
  const folders = kitFolders(lock, catalog.ownable, catalog.createOnly).flatMap((inner) =>
    regularFiles(rootReal, inner, SOURCE),
  );
  const present = ignoreTargets(lock, snapshot, brand).filter(
    (target) => lstatOrUndefined(path.join(rootReal, target)) !== undefined,
  );
  return { input: { lock, snapshot, state, folders: [...new Set(folders)], ignored: present }, hash };
}
