import { createHash } from 'node:crypto';
import { lstatSync } from 'node:fs';
import path from 'node:path';
import { projectStatus } from '../git-status.js';
import { isWorkFile } from '../work-files.js';

function stampOf(projectDir: string, file: string): string {
  try {
    const stats = lstatSync(path.join(projectDir, file));
    return `${String(stats.size)} ${String(stats.mtimeMs)}`;
  } catch {
    return 'missing';
  }
}

/**
 * The change set a proof report covers: sha256 of HEAD and each work file that differs from it, new ones included,
 * with its size and modification time. It reads no file, so a stop stays fast however much changed. Undefined when no
 * work file differs, and null when git cannot say.
 */
export function proofChangeSet(projectDir: string): string | null | undefined {
  const status = projectStatus(projectDir, true);
  if (status === undefined) return null;
  const files = status.entries.map((entry) => entry.path).filter(isWorkFile);
  if (files.length === 0) return undefined;
  const parts = files.sort().map((file) => `${file}\0${stampOf(projectDir, file)}`);
  return createHash('sha256')
    .update([status.head ?? '', ...parts].join('\0'))
    .digest('hex');
}
