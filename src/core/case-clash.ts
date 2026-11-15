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
 * The outcome for a lock path that differs from a rendered path only in case, or undefined for any other path:
 * where case does not count, as on macOS and Windows, both name one file, so deleting, replacing or moving the
 * lock's path would take the kit's file with it. It is skipped with a reason naming the clash, its lock entries kept.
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
