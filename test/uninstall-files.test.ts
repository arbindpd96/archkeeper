import { readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { slugNames } from '../src/core/brand.js';
import { npxLine } from '../src/core/command-words.js';
import { exists, fixtureCopy, writeFiles } from './helpers.js';
import { projectText } from './install-helpers.js';
import { existingClaudeSetup, initialisedProject, KIT, runInit, runUninstall } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { CONFIG, edit, LOCK, read } from './update-helpers.js';

const STATE = TEST_BRAND.stateDir;
const MINE = `${TEST_BRAND.hookDir}/mine.mjs`;
const RULES = KIT.modules.get('safety')?.manifest.permissions.deny ?? [];

describe('uninstall and the kit folders (#41, ADR-0014)', () => {
  it('lists every deny rule it removes by name on two rows, and each file with --verbose', async () => {
    const dir = await initialisedProject();
    const result = await runUninstall(dir, ['--yes', '--verbose']);
    expect(RULES).toHaveLength(6);
    const start = '  removes   .claude/settings.json permissions.deny: ';
    const lines = result.stdout.split('\n');
    const at = lines.findIndex((line) => line.startsWith(start));
    const [first = '', second = ''] = lines.slice(at, at + 2);
    expect(second).toMatch(/^ {12}\S/);
    expect(Math.max(first.length, second.length)).toBeLessThanOrEqual(100);
    const listed = `${first.slice(start.length)} ${second.trim()}`.split(', ');
    expect(listed.sort()).toEqual([...RULES].sort());
    expect(result.stdout).toContain(`  removes   ${TEST_BRAND.hookDir}/guard-bash.mjs\n`);
    expect(result.stdout).not.toContain('Add --verbose');
  });

  it('keeps and lists the files the user added to kit folders, and removes the kit folders it empties', async () => {
    const dir = await initialisedProject();
    writeFiles(dir, { [MINE]: 'export {};\n', '.claude/skills/why/notes.md': '# Notes\n' });
    const result = await runUninstall(dir, ['--yes']);
    expect(result.code).toBe(2);
    expect(readdirSync(path.join(dir, TEST_BRAND.hookDir))).toEqual(['mine.mjs']);
    expect(readdirSync(path.join(dir, '.claude/skills/why'))).toEqual(['notes.md']);
    expect(
      ['.claude/skills/decide', 'docs/features', '.claude/settings.json'].map((file) => exists(dir, file)),
    ).toEqual([false, false, false]);
    expect(result.stdout).toContain(
      `  kept      ${MINE}: the user added it to a kit folder, so it and the folder stay\n`,
    );
    expect(result.stdout).toContain(
      'Kept what the plan lists above; everything else the kit added is gone.\n',
    );
  });

  it('deletes its state, the config even when edited, but keeps its backups and their ignore file, and names the backup', async () => {
    const dir = await initialisedProject();
    edit(dir, CONFIG, (text) => `{\n  "note": "ours",${text.slice(1)}`);
    writeFiles(dir, { [`${STATE}/local/active-feature`]: 'billing\n' });
    const result = await runUninstall(dir, ['--yes']);
    expect(result.code).toBe(0);
    const backup = /A backup of what changed is in (\S+)\.\n/u.exec(result.stdout)?.[1] ?? '';
    expect(backup.startsWith(`${STATE}/local/backup/`)).toBe(true);
    expect(readdirSync(path.join(dir, STATE))).toEqual(['local']);
    expect(readdirSync(path.join(dir, STATE, 'local')).sort()).toEqual(['.gitignore', 'backup']);
    expect(read(dir, `${STATE}/local/.gitignore`)).toBe('*\n');
    expect(exists(dir, `${backup}/manifest.json`)).toBe(true);
  });

  it('keeps a doc the user changed with --force, though the lock calls it owned', async () => {
    const dir = await initialisedProject();
    const decisions = 'docs/decisions.md';
    edit(dir, decisions, (text) => `${text}\n- We chose Postgres.\n`);
    edit(dir, LOCK, (text) => {
      const lock = JSON.parse(text) as { files: Record<string, { strategy: string }> };
      const entry = lock.files[decisions];
      expect(entry?.strategy).toBe('create-only');
      lock.files[decisions] = { ...entry, strategy: 'owned' };
      return `${JSON.stringify(lock, null, 2)}\n`;
    });
    const result = await runUninstall(dir, ['--force', '--yes']);
    expect(read(dir, decisions)).toContain('We chose Postgres.');
    expect(result.stdout).toContain(
      `  kept      ${decisions}: the user changed it, and a file the kit writes only once stays even with --force\n`,
    );
  });

  it('prints a diff of each file it edits and keeps with --dry-run, writes nothing and exits 0', async () => {
    const dir = existingClaudeSetup();
    await runInit(dir, ['--yes']);
    const before = projectText(dir);
    const result = await runUninstall(dir, ['--dry-run']);
    expect(result.code).toBe(0);
    expect(projectText(dir)).toBe(before);
    expect(result.stdout).toContain('--- a/AGENTS.md\n+++ b/AGENTS.md\n');
    expect(result.stdout).toContain(`-<!-- ${TEST_BRAND.markerPrefix}:begin safety -->`);
    expect(result.stdout).toContain('  modify    AGENTS.md (takes out 6 kit blocks)\n');
    expect(result.stdout).toContain('\nDry run: nothing was written.\n');
  });

  it("keeps the blocks whose removal would change what the user's own text imports, with why (#41)", async () => {
    const { dir } = fixtureCopy('ts-app');
    writeFiles(dir, { 'CLAUDE.md': '[notes]:\n' });
    expect((await runInit(dir, ['--yes'])).code).toBe(0);
    edit(dir, 'CLAUDE.md', (text) => `${text}@docs/notes.md\n`);
    const claude = read(dir, 'CLAUDE.md');
    const result = await runUninstall(dir, ['--yes']);
    expect(result.code).toBe(2);
    expect(read(dir, 'CLAUDE.md')).toBe(claude);
    expect(result.stdout).toMatch(
      / {2}kept {6}CLAUDE\.md claude-code: taking its lines out would join .* no longer import/u,
    );
  });
});

describe('uninstall reads only the current state (#41, ADR-0012, ADR-0014)', () => {
  it('tells a project whose state is under an earlier name of the kit to run update first', async () => {
    const oldkit = { ...TEST_BRAND, ...slugNames('oldkit'), legacySlugs: [] };
    const dir = await initialisedProject({ brand: oldkit });
    const before = projectText(dir);
    const result = await runUninstall(dir, ['--yes']);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(
      `Try: run ${npxLine('update')} first, which moves it to ${STATE}, then ${npxLine('remove')}`,
    );
    expect(projectText(dir)).toBe(before);
  });

  it('refuses a project with no lock, which it cannot tell what the kit wrote in', async () => {
    const { dir } = fixtureCopy('ts-app');
    const result = await runUninstall(dir, ['--yes']);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(`${LOCK}: is missing, so remove cannot tell what the kit wrote`);
  });

  it('refuses a lock a newer kit wrote, and changes nothing', async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes'], { version: '2.0.0' })).code).toBe(0);
    const before = projectText(dir);
    const result = await runUninstall(dir, ['--yes']);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('newer than this one (1.0.0)');
    expect(projectText(dir)).toBe(before);
  });

  it('rebuilds a lock a git merge left with conflict markers, with a warning, and goes on', async () => {
    const dir = await initialisedProject();
    const lock = read(dir, LOCK);
    writeFiles(dir, { [LOCK]: `<<<<<<< ours\n${lock}=======\n${lock}>>>>>>> theirs\n` });
    const result = await runUninstall(dir, ['--yes']);
    expect(result.code).toBe(0);
    expect(result.stderr).toContain(`${LOCK} has git conflict markers, so remove rebuilds it`);
    expect(exists(dir, 'AGENTS.md')).toBe(false);
  });
});
