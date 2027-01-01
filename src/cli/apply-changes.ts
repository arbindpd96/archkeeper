import { readdirSync } from 'node:fs';
import { BRAND, type Brand } from '../core/brand.js';
import { ApplyError } from '../core/errors.js';
import { HASH } from '../core/hash.js';
import { blobHashes, type Lock, lockFilePath, sameLock } from '../core/lock.js';
import type { Plan } from '../core/plan.js';
import { localIgnoreFile, type SavedPath } from './backup.js';
import { baseFolder, compressed } from './blob-store.js';
import { confinedPath, lstatOrUndefined, readConfined } from './project-files.js';
import { reasonOf } from './thrown.js';

/**
 * A plan the apply takes: core's, or one whose null `lockText` deletes the lock, as uninstall's does, and whose
 * `vacated` paths, deleted by this run or an earlier one, leave their folders to go once empty.
 */
export type Applicable = Omit<Plan, 'lockText'> & {
  readonly lockText: string | null;
  readonly vacated?: readonly string[];
};

/** One path an apply changes, with the bytes to write or null to delete it. */
export interface Change {
  readonly relative: string;
  readonly absolute: string;
  readonly data: Buffer | string | null;
  /** The path a move takes this target's bytes from, once they are read for the backup (ADR-0012). */
  readonly from?: string;
  /** The mode to write with: a moved file keeps its source's, such as a backup's 0600. */
  readonly mode?: number;
}

function blobChanges(rootReal: string, plan: Applicable, brand: Brand): Change[] {
  return [...plan.blobs].flatMap(([hash, content]) => {
    const relative = `${baseFolder(brand)}/${hash}`;
    const absolute = confinedPath(rootReal, relative, 'written by the plan');
    return lstatOrUndefined(absolute) === undefined
      ? [{ relative, absolute, data: compressed(content) }]
      : [];
  });
}

// A target the apply writes itself, a blob or the local folder's own ignore file, leaves its move only the delete.
function moveChanges(rootReal: string, plan: Applicable, made: ReadonlySet<string>): Change[] {
  const confined = (relative: string): string => confinedPath(rootReal, relative, 'moved by the plan');
  return plan.moves.flatMap(({ from, to }) => [
    ...(made.has(to) ? [] : [{ relative: to, absolute: confined(to), data: null, from }]),
    { relative: from, absolute: confined(from), data: null },
  ]);
}

function lockChange(rootReal: string, plan: Applicable, brand: Brand): Change[] {
  const relative = lockFilePath(brand);
  const absolute = confinedPath(rootReal, relative, 'written by the plan');
  const current = readConfined(rootReal, relative, 'the kit lock');
  if (plan.lockText === null) return current === undefined ? [] : [{ relative, absolute, data: null }];
  const same = current?.kind === 'file' && sameLock(current.content, plan.lockText);
  return same ? [] : [{ relative, absolute, data: plan.lockText }];
}

/**
 * Every change applying `plan` makes, in order: each missing base blob, each move (its target, then the delete of its
 * source), each file of the plan, then the lock, written when its content changes or deleted when the plan's is null.
 * An interrupted run so leaves the previous lock, and the next run plans again.
 */
export function changes(rootReal: string, plan: Applicable, brand: Brand): Change[] {
  const blobs = blobChanges(rootReal, plan, brand);
  const made = new Set([...blobs.map((blob) => blob.relative), localIgnoreFile(brand)]);
  const writes = [...plan.writes].map(([relative, data]) => ({
    relative,
    absolute: confinedPath(rootReal, relative, 'written by the plan'),
    data,
  }));
  return [...blobs, ...moveChanges(rootReal, plan, made), ...writes, ...lockChange(rootReal, plan, brand)];
}

function listed(rootReal: string, folder: string): string[] {
  const absolute = confinedPath(rootReal, folder, 'the kit base folder');
  if (lstatOrUndefined(absolute)?.isDirectory() !== true) return [];
  try {
    return readdirSync(absolute);
  } catch (error) {
    throw new ApplyError({
      file: folder,
      location: '',
      problem: `could not be listed (${reasonOf(error)}), so the kit cannot tell which blobs it no longer needs`,
      hint: 'fix its permissions and run again',
    });
  }
}

/**
 * Each blob of `<state dir>/base/` that `lock` no longer references (ADR-0014), such as one a lock merge resolved
 * to the other side left: a regular file named like a blob. Anything else there stays.
 */
export function unreferencedBlobs(rootReal: string, lock: Lock, brand: Brand): string[] {
  const folder = baseFolder(brand);
  const referenced = blobHashes(lock);
  return listed(rootReal, folder)
    .filter((name) => HASH.test(name) && !referenced.has(name))
    .map((name) => `${folder}/${name}`)
    .filter((relative) => lstatOrUndefined(confinedPath(rootReal, relative, 'pruned'))?.isFile() === true);
}

/**
 * The project paths applying `plan` writes or deletes, in the order it changes them: each missing base blob, both
 * ends of each move, each file of the plan, the lock when its content changes, then each blob the planned lock no
 * longer references, which the apply removes once the lock is written. Empty when the apply would change nothing.
 */
export function plannedWrites(rootReal: string, plan: Applicable, brand: Brand = BRAND): string[] {
  const paths = changes(rootReal, plan, brand).map((change) => change.relative);
  const pruned = unreferencedBlobs(rootReal, plan.lock, brand).filter((blob) => !plan.writes.has(blob));
  return [...paths, ...pruned];
}

function stale(file: string, problem: string, hint: string): ApplyError {
  return new ApplyError({ file, location: '', problem, hint });
}

/**
 * The changes with each move's target holding its source's bytes and mode, as read for the backup. A source that is
 * no longer a regular file, or a target that something now occupies, is refused before anything is written.
 */
export function movedChanges(listed: readonly Change[], current: readonly SavedPath[]): Change[] {
  const saved = new Map(current.map((path) => [path.relative, path.saved]));
  return listed.map((change, index) => {
    if (change.from === undefined) return change;
    const source = saved.get(change.from);
    if (source?.type !== 'file') {
      throw stale(
        change.from,
        'changed after the plan was made, so the kit wrote nothing',
        'run again to plan against the file as it is now',
      );
    }
    if (current[index]?.saved.type !== 'absent') {
      throw stale(
        change.relative,
        `is where the kit moves ${change.from}, but something is there now, so the kit wrote nothing`,
        `move ${change.relative} out of the way, or merge it into ${change.from}, and run again`,
      );
    }
    return { ...change, data: source.bytes, mode: source.mode };
  });
}
