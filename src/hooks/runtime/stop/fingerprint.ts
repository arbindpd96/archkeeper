import { lstatSync } from 'node:fs';
import path from 'node:path';
import { exactHash } from '../../../core/hash.js';
import { changedFiles, projectStatus } from '../git-status.js';
import { readProjectFile } from '../../../system/project.js';
import { isWorkFile } from '../work-files.js';

// A work file's content hash, or, for what cannot be read whole, such as a folder git lists as untracked, a file over
// 1 MB or a symlink, its size and modification time.
function contentOf(projectDir: string, file: string): string {
  const read = readProjectFile(projectDir, file, 1_000_000);
  if ('text' in read) return exactHash(read.text);
  try {
    const stats = lstatSync(path.join(projectDir, file));
    return `${String(stats.size)} ${String(stats.mtimeMs)}`;
  } catch {
    return 'missing';
  }
}

/**
 * The change set a stop check runs on (#38): sha256 of HEAD, the command, and each work file that differs from HEAD,
 * untracked ones included, in path order with its content's hash. Undefined when no work file differs, and null when
 * git cannot say: no git, no repository, its calls ran out of time, or a repository whose own config sets a filter
 * program or a promisor remote.
 */
export function changeFingerprint(projectDir: string, command: readonly string[]): string | null | undefined {
  const status = projectStatus(projectDir, true);
  if (status === undefined) return null;
  const files = changedFiles(status, isWorkFile);
  if (files.length === 0) return undefined;
  const parts = files.map((file) => `${file}\0${contentOf(projectDir, file)}`);
  return exactHash(`${status.head ?? ''}\0${JSON.stringify(command)}\0${parts.join('\0')}`);
}
