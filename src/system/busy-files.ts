import { renameSync, rmSync } from 'node:fs';

/** The rename {@link renameWithRetry} calls, injectable so a test can raise EPERM or EBUSY on chosen attempts. */
export type Rename = (from: string, to: string) => void;

/** Stands still for so many milliseconds. */
export function pause(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Does a step on a file, and up to six times again on EPERM and EBUSY, after 10 to 320 milliseconds.
 * Windows raises those while an antivirus, an editor or another hook briefly holds the file.
 * Any other error, or the last retry's, is thrown.
 */
export function withRetry<T>(step: () => T): T {
  for (let delay = 10; ; delay *= 2) {
    try {
      return step();
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (delay > 320 || (code !== 'EPERM' && code !== 'EBUSY')) throw error;
      pause(delay);
    }
  }
}

/** Renames `from` over `to` with {@link withRetry}. */
export function renameWithRetry(from: string, to: string, rename: Rename = renameSync): void {
  withRetry(() => {
    rename(from, to);
  });
}

/**
 * Deletes a file with {@link withRetry}, if it is there, and says whether it is gone.
 * It does not throw, so that a cleanup leaves the error that made it necessary to report.
 */
export function removeWithRetry(file: string): boolean {
  try {
    withRetry(() => {
      rmSync(file, { force: true });
    });
    return true;
  } catch {
    return false;
  }
}
