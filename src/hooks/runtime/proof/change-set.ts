import { createHash } from 'node:crypto';
import { BRAND } from '../../../core/brand.js';
import { projectStatus } from '../git-status.js';
import { isWorkFile } from '../work-files.js';

// What init and update write, apart from the docs and state isWorkFile leaves out. Git lists a folder it does not
// track yet as one entry, such as `.claude/`, so each folder counts as a whole.
const KIT_FILE = /^\.(?:(?:claude|agents)(?:\/|$)|git(?:ignore|attributes)$)/;

function isProofWork(file: string): boolean {
  return isWorkFile(file) && !KIT_FILE.test(file) && !file.endsWith(BRAND.sidecarSuffix);
}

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
  const files = status.entries.map((entry) => entry.path).filter(isProofWork);
  if (files.length === 0) return undefined;
  return createHash('sha256')
    .update([status.head, ...files.sort()].join('\0'))
    .digest('hex');
}
