import { lstatSync } from 'node:fs';
import path from 'node:path';
import { exactHash } from '../../../core/hash.js';
import { changedFiles } from '../git-status.js';
import { projectText } from '../../../system/project.js';
import { lookAt } from '../proof/work-change.js';
import { isWorkFile } from '../work-files.js';

// Some entries cannot be read whole: a folder git lists as untracked, a file over 1 MB, a symlink. For those the size
// and the modification time stand in for the content.
function contentOf(projectDir: string, file: string): string {
  const text = projectText(projectDir, file);
  if (text !== undefined) return exactHash(text);
  try {
    const stats = lstatSync(path.join(projectDir, file));
    return `${String(stats.size)} ${String(stats.mtimeMs)}`;
  } catch {
    return 'missing';
  }
}

/**
 * The change set a stop check runs on: a hash of HEAD, the command, and the changed work files with their contents.
 * Undefined when no work file differs from HEAD. Null when git cannot say, as `projectStatus` explains.
 */
export function changeFingerprint(
  projectDir: string,
  command: readonly string[],
  look = lookAt(projectDir),
): string | null | undefined {
  const status = look.status();
  if (status === undefined) return null;
  const files = changedFiles(status, isWorkFile);
  if (files.length === 0) return undefined;
  const parts = files.map((file) => `${file}\0${contentOf(projectDir, file)}`);
  return exactHash(`${status.head ?? ''}\0${JSON.stringify(command)}\0${parts.join('\0')}`);
}
