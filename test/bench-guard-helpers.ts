import path from 'node:path';
import type { GuardSetup } from '../benchmarks/numbers/guard-verdicts.mjs';
import { REPO_ROOT, tempDir, writeFiles } from './helpers.js';

/** A project with two fixed rules, and this checkout's built hooks; it needs no built program. */
export function guardSetup(): GuardSetup {
  const project = tempDir();
  const settings = { permissions: { deny: ['Read(**/.env)', 'Bash(rm -rf:*)', 'Bash(tree:*)'] } };
  writeFiles(project, { '.claude/settings.json': JSON.stringify(settings) });
  return { hooksDir: path.join(REPO_ROOT, 'dist/hooks'), project };
}
