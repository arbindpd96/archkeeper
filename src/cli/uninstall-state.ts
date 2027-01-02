import { npxLine, WORDS } from '../core/command-words.js';
import { LockError, UsageError } from '../core/errors.js';
import { type Lock, lockFilePath, lockSides } from '../core/lock.js';
import { rebuildLock } from '../core/lock-rebuild.js';
import type { Ownership, Snapshot } from '../core/plan-types.js';
import { foldersOfKitFiles, type UninstallInput } from '../core/uninstall-plan.js';
import { uninstallSnapshotPaths } from '../core/uninstall-sidecar.js';
import { assertRealStateFolders, backupsFolder } from './backup.js';
import { presentIgnoreTargets } from './ignored-files.js';
import { baseTexts, blobNames, readProjectLock } from './install.js';
import { readSnapshot, regularFiles } from './project-files.js';
import type { Run } from './run.js';

/** The flags of `uninstall` itself; the global ones come from the session. */
export interface UninstallFlags {
  readonly dryRun?: boolean;
  /** Also remove the kit files, blocks and entries the user changed, after a question that `--yes` answers. */
  readonly force?: boolean;
  readonly verbose?: boolean;
}

/** One run of `uninstall`, with its flags. */
export interface UninstallRun extends Run {
  readonly flags: UninstallFlags;
}

/** What uninstall plans from, and the sha256 of the lock as read, which the apply expects unchanged. */
export interface UninstallState {
  readonly input: UninstallInput;
  readonly hash: string;
}

const SOURCE = `read for ${WORDS.remove}`;

function missingLock({ brand }: UninstallRun): UsageError {
  const file = lockFilePath(brand);
  const restore = `git restore ${file}`;
  return new UsageError({
    file,
    location: '',
    problem: `is missing, so ${WORDS.remove} cannot tell what ${brand.displayName} wrote`,
    hint: `bring it back with ${restore}; if git never had it, ${brand.displayName} is not set up here`,
    run: [restore],
  });
}

function rebuilt(run: UninstallRun, sides: readonly Lock[], snapshot: Snapshot): Lock {
  const file = lockFilePath(run.brand);
  run.asking.report.warn(
    `${file} has git conflict markers, so ${WORDS.remove} rebuilds it from its readable sides and the files as they are`,
  );
  const lock = rebuildLock(sides, snapshot, blobNames(run.rootReal, run.brand), run.brand);
  if (lock !== undefined) return lock;
  throw new LockError({
    file,
    location: '',
    problem:
      `has git conflict markers and no side ${run.brand.displayName} can read, ` +
      `so ${WORDS.remove} cannot tell what it wrote`,
    hint: `restore ${file} from git, or resolve the conflict by hand, then run ${npxLine('remove')}`,
    run: [npxLine('remove')],
  });
}

/** Reads what uninstall plans from; a missing lock is a UsageError, and one of a newer kit is refused (ADR-0014). */
export function readUninstallState(run: UninstallRun, ownership: Ownership): UninstallState {
  const { rootReal, brand } = run;
  assertRealStateFolders(rootReal, brand);
  const { read, hash } = readProjectLock(rootReal, run.kit, brand);
  if (read === undefined || hash === null) throw missingLock(run);
  const snapshot = readSnapshot(rootReal, uninstallSnapshotPaths(lockSides(read), brand));
  const lock = read.conflicted ? rebuilt(run, read.sides, snapshot) : read.lock;
  const backups = backupsFolder(brand);
  const state = regularFiles(rootReal, brand.stateDir, SOURCE, (inner) => inner === backups);
  const folders = foldersOfKitFiles(lock, ownership).flatMap((inner) =>
    regularFiles(rootReal, inner, SOURCE),
  );
  const present = presentIgnoreTargets(rootReal, lock, snapshot, brand);
  const bases = baseTexts(rootReal, brand, lock);
  return { input: { lock, snapshot, state, folders: [...new Set(folders)], ignored: present, bases }, hash };
}
