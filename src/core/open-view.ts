import { ArchkeeperError, type ProblemReport } from './errors.js';
import type { ProjectView } from './stack-profile.js';

const CLOSED = new Set(['EACCES', 'EPERM']);

function isClosed(error: unknown): boolean {
  if (error instanceof ArchkeeperError) return true;
  return error instanceof Error && 'code' in error && CLOSED.has(String(error.code));
}

/**
 * A view for files that only help, such as a Makefile or a package of a workspace.
 * What may not be read counts as absent, with one warning, so that it never stops a setup. Each folder is listed once.
 */
export function openView(view: ProjectView, warnings: ProblemReport[] = []): ProjectView {
  const lists = new Map<string, readonly string[]>();
  const orAbsent = <T>(file: string, read: () => T, absent: T): T => {
    try {
      return read();
    } catch (error) {
      if (!isClosed(error)) throw error;
      const isKnown = warnings.some((warning) => warning.file === file);
      const problem = 'may not be read, so it is left out';
      const hint = 'make it readable to you if it should count';
      if (!isKnown) warnings.push({ file, location: 'permissions', problem, hint });
      return absent;
    }
  };
  return {
    ...view,
    read: (file) => orAbsent(file, () => view.read(file), undefined),
    list: (folder) => {
      const names = lists.get(folder) ?? orAbsent(folder, () => view.list(folder), []);
      lists.set(folder, names);
      return names;
    },
  };
}
