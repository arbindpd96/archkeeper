import type { Lock } from './lock.js';
import { foldedPath } from './paths.js';
import type { PathOutcome } from './plan-types.js';

/** Each rendered path by its folded form, the form two paths share when they name one file on macOS and Windows. */
export function foldedPaths(paths: Iterable<string>): ReadonlyMap<string, string> {
  return new Map([...paths].map((path) => [foldedPath(path), path]));
}

function lockEntriesOf(lock: Lock, path: string): Pick<PathOutcome, 'file' | 'blocks' | 'json'> {
  const file = lock.files.get(path);
  const blocks = lock.blocks.get(path);
  const json = lock.json.get(path);
  return {
    ...(file === undefined ? {} : { file }),
    ...(blocks === undefined ? {} : { blocks }),
    ...(json === undefined ? {} : { json }),
  };
}

/**
 * Skips a lock path that differs from a rendered one only in case; undefined for any other path.
 * On macOS and Windows both name one file, so a change to the lock's path would take the kit's file with it.
 */
export function caseClash(
  path: string,
  rendered: ReadonlyMap<string, string>,
  lock: Lock,
): PathOutcome | undefined {
  const clash = rendered.get(foldedPath(path));
  if (clash === undefined || clash === path) return undefined;
  const reason = `names the same file as ${clash} where case does not count, as on macOS and Windows, so the kit leaves it and its lock entry alone`;
  return { ops: [{ kind: 'skip', path, reason }], removed: [], ...lockEntriesOf(lock, path) };
}
