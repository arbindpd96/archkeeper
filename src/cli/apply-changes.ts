import { readdirSync } from 'node:fs';
import { BRAND, type Brand } from '../core/brand.js';
import { ApplyError } from '../core/errors.js';
import { HASH } from '../core/hash.js';
import { blobHashes, type Lock, lockFilePath, sameLock } from '../core/lock.js';
import type { Plan } from '../core/plan.js';
import { baseFolder, compressed } from './blob-store.js';
import { confinedPath, lstatOrUndefined, readConfined } from './project-files.js';
import { reasonOf } from './thrown.js';

/**
 * A plan the apply takes; a null `lockText` deletes the lock, as uninstall's does.
 * The folders of its `vacated` paths go once they are empty.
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

function lockChange(rootReal: string, plan: Applicable, brand: Brand): Change[] {
  const relative = lockFilePath(brand);
  const absolute = confinedPath(rootReal, relative, 'written by the plan');
  const current = readConfined(rootReal, relative, 'the kit lock');
  if (plan.lockText === null) return current === undefined ? [] : [{ relative, absolute, data: null }];
  const same = current?.kind === 'file' && sameLock(current.content, plan.lockText);
  return same ? [] : [{ relative, absolute, data: plan.lockText }];
}

/**
 * Every change that applying `plan` makes, in order: base blobs, files, then the lock.
 * With the lock last, an interrupted run leaves the previous one, and the next run plans again.
 */
export function changes(rootReal: string, plan: Applicable, brand: Brand): Change[] {
  const writes = [...plan.writes].map(([relative, data]) => ({
    relative,
    absolute: confinedPath(rootReal, relative, 'written by the plan'),
    data,
  }));
  return [...blobChanges(rootReal, plan, brand), ...writes, ...lockChange(rootReal, plan, brand)];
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
 * Each blob of `<state dir>/base/` that `lock` no longer references, such as one left by a git merge (ADR-0014).
 * Anything that is not named like a blob stays.
 */
export function unreferencedBlobs(rootReal: string, lock: Lock, brand: Brand): string[] {
  const folder = baseFolder(brand);
  const referenced = blobHashes(lock);
  return listed(rootReal, folder)
    .filter((name) => HASH.test(name) && !referenced.has(name))
    .map((name) => `${folder}/${name}`)
    .filter((relative) => lstatOrUndefined(confinedPath(rootReal, relative, 'pruned'))?.isFile() === true);
}

/** Every project path that applying `plan` writes or deletes, in order; empty when it would change nothing. */
export function plannedWrites(rootReal: string, plan: Applicable, brand: Brand = BRAND): string[] {
  const paths = changes(rootReal, plan, brand).map((change) => change.relative);
  const pruned = unreferencedBlobs(rootReal, plan.lock, brand).filter((blob) => !plan.writes.has(blob));
  return [...paths, ...pruned];
}
