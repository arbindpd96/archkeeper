import { exactHash } from '../../../core/hash.js';
import { changedFiles, projectStatus } from '../git-status.js';
import { isFeatureWork } from '../work-files.js';

/**
 * The change set a proof report covers: sha256 of HEAD and the names of the work files that differ from it, new ones
 * included and the kit's own left out. Editing one of those files again keeps the set, since the hook cannot tell the
 * user's edits from Claude's. Undefined when no such file differs or before the first commit, when every file is new,
 * and null when git cannot say. Without `untracked` it covers only the files git tracks.
 */
export function proofChangeSet(projectDir: string, untracked = true): string | null | undefined {
  const status = projectStatus(projectDir, untracked);
  if (status === undefined) return null;
  if (status.head === undefined) return undefined;
  const files = changedFiles(status, isFeatureWork);
  return files.length === 0 ? undefined : exactHash([status.head, ...files].join('\0'));
}
