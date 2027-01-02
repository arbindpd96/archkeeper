import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs';
import path from 'node:path';

// Windows has neither flag.
type Optional = Partial<typeof constants>;
/** Opens a path without following a symlink where the platform supports it. */
export const NO_FOLLOW = (constants as Optional).O_NOFOLLOW ?? 0;
const NON_BLOCKING = (constants as Optional).O_NONBLOCK ?? 0;

/** Opens a path for reading, without waiting on a FIFO, and throws for a symlink on every platform. */
export function openToRead(file: string): number {
  if (NO_FOLLOW === 0 && lstatSync(file).isSymbolicLink()) {
    throw Object.assign(new Error(`${file} is a symlink`), { code: 'ELOOP' });
  }
  return openSync(file, constants.O_RDONLY | NO_FOLLOW | NON_BLOCKING);
}

/**
 * The project folder a hook works in: `CLAUDE_PROJECT_DIR`, or the working folder when it is unset or empty.
 * Both guards and the runtime take it from here, so they never disagree about where the project is.
 */
export function projectDirOf(env: NodeJS.ProcessEnv, cwd: string): string {
  const named = env.CLAUDE_PROJECT_DIR;
  return named === undefined || named === '' ? cwd : named;
}

/** A path with forward slashes, the form hooks report paths in on every OS (ADR-0015). */
export function slashed(file: string): string {
  return file.replaceAll('\\', '/');
}

/** The real path of a file or folder, or undefined when it does not exist or cannot be resolved. */
export function realOrUndefined(file: string): string | undefined {
  try {
    return realpathSync.native(file);
  } catch {
    return undefined;
  }
}

/** Tells whether `real` is `root` or lies under it; both are real paths. */
export function isInside(root: string, real: string): boolean {
  const relative = path.relative(root, real);
  return (
    relative === '' ||
    (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
  );
}

// Reads one byte past the limit, which shows that a file grew after its fstat. Such a file is refused, or cut at the
// limit when only its head is wanted.
function readCapped(descriptor: number, limit: number, head: boolean): string | null {
  const buffer = Buffer.alloc(limit + 1);
  let length = 0;
  let read: number;
  do {
    read = readSync(descriptor, buffer, length, buffer.length - length, null);
    length += read;
  } while (read > 0 && length < buffer.length);
  if (length > limit && !head) return null;
  return buffer.toString('utf8', 0, Math.min(length, limit));
}

/**
 * Reads a regular file of at most `maxBytes`, or with `head` the first `maxBytes` of a larger one.
 * Null for anything else, and for a file that grew while it was read. Throws when the path cannot be opened, as for a
 * symlink.
 */
export function readRegularFile(file: string, maxBytes: number, head = false): string | null {
  const descriptor = openToRead(file);
  try {
    const stats = fstatSync(descriptor);
    if (!stats.isFile() || (stats.size > maxBytes && !head)) return null;
    return readCapped(descriptor, Math.min(stats.size, maxBytes), head);
  } finally {
    closeSync(descriptor);
  }
}

/** Why a project file cannot be read, or its text; `missing` when nothing is at the path. */
export type ProjectRead =
  { readonly text: string } | { readonly missing: true } | { readonly problem: string };

/**
 * Reads a file by its project-relative path, if it is a regular one that really lies inside the project (ADR-0015).
 * A symlink counts as a problem. With `head`, it reads the first `maxBytes` of a larger file.
 */
export function readProjectFile(
  projectDir: string,
  relative: string,
  maxBytes: number,
  head = false,
): ProjectRead {
  const file = path.join(projectDir, ...relative.split('/'));
  try {
    const stats = lstatSync(file, { throwIfNoEntry: false });
    if (stats === undefined) return { missing: true };
    if (stats.isSymbolicLink()) return { problem: 'it is a symlink' };
    if (!isInside(realpathSync.native(projectDir), realpathSync.native(file))) {
      return { problem: 'it resolves outside the project' };
    }
    const text = readRegularFile(file, maxBytes, head);
    return text === null ? { problem: 'it is not a regular file of a readable size' } : { text };
  } catch {
    return { problem: 'it could not be read' };
  }
}

/** The text {@link readProjectFile} finds, of a file up to 1 MB unless said else, or undefined when it finds none. */
export function projectText(
  projectDir: string,
  relative: string,
  maxBytes = 1_000_000,
  head = false,
): string | undefined {
  const read = readProjectFile(projectDir, relative, maxBytes, head);
  return 'text' in read ? read.text : undefined;
}
