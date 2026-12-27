import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { install } from '../src/cli/install.js';
import { tempDir, writeFiles } from './helpers.js';
import { fixtureTree, OPTIONS } from './install-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

const BACKUPS = `${TEST_BRAND.stateDir}/local/backup`;
const FUTURE = ['99991231T235959998Z-00000000', '99991231T235959999Z-00000000'];

// A run that changes AGENTS.md, as a fresh install over the user's edit, and the backup it took.
function changedRun(dir: string, run: number): string {
  writeFiles(dir, { 'AGENTS.md': `# Agents ${String(run)}\n` });
  rmSync(path.join(dir, TEST_BRAND.stateDir, 'lock.json'), { force: true });
  return install(dir, fixtureTree(), OPTIONS).applied.backup ?? '';
}

describe('backup pruning (#24)', () => {
  it('keeps the last runs before this one, however many run folders a repository dates in the future', () => {
    const dir = tempDir();
    const first = changedRun(dir, 0);
    for (const name of FUTURE) {
      mkdirSync(path.join(dir, BACKUPS, name));
      writeFileSync(path.join(dir, BACKUPS, name, 'manifest.json'), '{}\n');
    }
    const runs = [first, changedRun(dir, 1), changedRun(dir, 2)];
    for (const run of runs) expect(existsSync(path.join(dir, run)), run).toBe(true);
    changedRun(dir, 3);
    expect(existsSync(path.join(dir, first))).toBe(false);
    expect(readdirSync(path.join(dir, BACKUPS)).filter((name) => FUTURE.includes(name))).toEqual(FUTURE);
  });
});
