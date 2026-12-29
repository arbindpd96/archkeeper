import { existsSync, renameSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { planInstall } from '../src/core/plan.js';
import type { Ownable } from '../src/core/plan-types.js';
import { hookArgument } from '../src/core/render-json.js';
import { LOCAL_SETTINGS_FILE } from '../src/core/targets.js';
import { UNINSTALL_REASONS as WHY } from '../src/core/uninstall-outcome.js';
import { kitFolders, planUninstall } from '../src/core/uninstall-plan.js';
import { commitFiles, fixtureCopy, foldsCase, git, writeFiles } from './helpers.js';
import { filesUnder } from './install-helpers.js';
import { KIT, runInit, runUninstall, runUpdate } from './init-helpers.js';
import { applied, CONTEXT, fileEntry, snapshotOf, TEST_BRAND, treeOf } from './plan-fixtures.js';
import { configure, edit, read } from './update-helpers.js';

const ALL: Ownable = () => true;
const DECISIONS = 'docs/decisions.md';
const IGNORE_REASON =
  'it ignores CLAUDE.local.md, which would show in git status without it; delete the block once you ignore it elsewhere';

async function initialised(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  expect((await runInit(dir, ['--yes'])).code).toBe(0);
  return dir;
}

describe('uninstall takes which files are docs from the catalog, not the untrusted lock (#41, ADR-0014)', () => {
  const tree = treeOf(
    [DECISIONS, fileEntry('# Decisions\n', 'create-only')],
    ['tools/run.md', fileEntry('Run.\n')],
  );
  const plan = planInstall(tree, snapshotOf({}), undefined, CONTEXT);
  const files = new Map(plan.lock.files);
  for (const [file, entry] of plan.lock.files) files.set(file, { ...entry, strategy: 'owned' });
  const lock = { ...plan.lock, files };
  const snapshot = new Map([
    ...applied(snapshotOf({}), plan),
    ...snapshotOf({ [DECISIONS]: '# Decisions\n\n- Postgres.\n' }),
  ]);
  const createOnly = (file: string): boolean => file === DECISIONS;

  it('keeps a doc the user changed, even with --force, though the lock calls it owned', () => {
    const input = { lock, snapshot, state: [], folders: [] };
    const forced = planUninstall(input, { ownable: ALL, brand: TEST_BRAND, force: true, createOnly });
    expect(forced.kept).toEqual([{ path: DECISIONS, reason: WHY.changedDoc }]);
    expect(forced.writes.has(DECISIONS)).toBe(false);
    expect(forced.writes.get('tools/run.md')).toBeNull();
  });

  it("never takes a doc's folder for a kit folder, whose other files it would list as added", () => {
    expect(kitFolders(lock, ALL)).toEqual(['docs', 'tools']);
    expect(kitFolders(lock, ALL, createOnly)).toEqual(['tools']);
  });

  it('removes a doc still as the kit wrote it, as before', () => {
    const input = { lock, snapshot: applied(snapshotOf({}), plan), state: [], folders: [] };
    const result = planUninstall(input, { ownable: ALL, brand: TEST_BRAND, createOnly });
    expect([result.writes.get(DECISIONS), result.writes.get('tools/run.md')]).toEqual([null, null]);
  });
});

describe('uninstall keeps the .gitignore block that ignores a file the project holds (#41)', () => {
  it('keeps and lists the block while CLAUDE.local.md exists, even with --force, so git status never shows it', async () => {
    const dir = await initialised();
    writeFiles(dir, { 'CLAUDE.local.md': '# My notes\n' });
    for (const args of [
      ['--yes', '--dry-run'],
      ['--yes', '--force'],
    ]) {
      const result = await runUninstall(dir, args);
      expect(result.stdout).toContain(`  kept      .gitignore base: ${IGNORE_REASON}\n`);
    }
    expect(read(dir, '.gitignore')).toContain('CLAUDE.local.md\n');
    expect(read(dir, 'CLAUDE.local.md')).toBe('# My notes\n');
  });

  it('removes the block once nothing it names is there', async () => {
    const dir = await initialised();
    const result = await runUninstall(dir, ['--yes']);
    expect(result.code).toBe(0);
    expect(existsSync(path.join(dir, '.gitignore'))).toBe(false);
  });
});

describe('update keeps the .gitignore block that ignores a file the project holds (#40, #41)', () => {
  it('keeps and lists the block once the config leaves every module out, so git status never shows the file', async () => {
    const { dir } = fixtureCopy('ts-app');
    git(dir, 'init', '-q', '-b', 'main');
    commitFiles(dir, {}, { message: 'fixture' });
    expect((await runInit(dir, ['--yes'])).code).toBe(0);
    writeFiles(dir, { 'CLAUDE.local.md': '# My notes\n' });
    configure(dir, { modules: { remove: [...KIT.modules.keys()] } });
    const result = await runUpdate(dir, ['--yes']);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain(
      `  kept      .gitignore base: the kit no longer writes it, but ${IGNORE_REASON}; kept\n`,
    );
    expect(read(dir, '.gitignore')).toContain('CLAUDE.local.md\n');
    expect(git(dir, 'status', '--porcelain', '--untracked-files=all')).not.toContain('CLAUDE.local.md');
    expect((await runUpdate(dir, ['--check'])).code).toBe(0);
  });
});

describe.runIf(foldsCase())('the state folder spelled otherwise on disk (ADR-0014)', () => {
  it('refuses uninstall while local/ is spelled Local/, so the backups and their ignore file stay', async () => {
    const dir = await initialised();
    const local = path.join(dir, TEST_BRAND.stateDir, 'local');
    renameSync(local, path.join(dir, TEST_BRAND.stateDir, 'Local'));
    const before = filesUnder(dir);
    expect(before).toContain(`${TEST_BRAND.stateDir}/Local/.gitignore`);
    expect(before.some((file) => file.startsWith(`${TEST_BRAND.stateDir}/Local/backup/`))).toBe(true);
    const result = await runUninstall(dir, ['--yes']);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('is refused: it is spelled "Local" on disk');
    expect(filesUnder(dir)).toEqual(before);
  });

  it('refuses uninstall and update while local/.gitignore is spelled .GITIGNORE, so the backups stay ignored', async () => {
    const dir = await initialised();
    const local = path.join(dir, TEST_BRAND.stateDir, 'local');
    renameSync(path.join(local, '.gitignore'), path.join(local, '.GITIGNORE'));
    const before = filesUnder(dir);
    for (const run of [runUninstall, runUpdate]) {
      const result = await run(dir, ['--yes']);
      expect(result.code).toBe(1);
      expect(result.stderr).toContain('is refused: it is spelled ".GITIGNORE" on disk');
    }
    expect(filesUnder(dir)).toEqual(before);
  });
});

describe("uninstall's state rules read names in any case, as macOS and Windows open them (ADR-0014)", () => {
  it('keeps the backups and their ignore file however a repository spells them', () => {
    const plan = planInstall(treeOf(), snapshotOf({}), undefined, CONTEXT);
    const state = ['local/.GITIGNORE', 'Local/Backup/run/manifest.json', 'config.json'].map(
      (file) => `${TEST_BRAND.stateDir}/${file}`,
    );
    const result = planUninstall(
      { lock: plan.lock, snapshot: snapshotOf({}), state, folders: [] },
      { ownable: ALL, brand: TEST_BRAND },
    );
    expect([...result.writes.keys()]).toEqual([`${TEST_BRAND.stateDir}/config.json`]);
  });
});

describe('a registration in the local settings keeps its kit bundle (#40, #41)', () => {
  const bundle = `${TEST_BRAND.hookDir}/format-on-edit.mjs`;
  const local = JSON.stringify({
    hooks: {
      PostToolUse: [
        { matcher: 'Edit', hooks: [{ type: 'command', command: 'node', args: [hookArgument(bundle)] }] },
      ],
    },
  });
  const held = `a hook registration in ${LOCAL_SETTINGS_FILE} still runs it`;

  it('keeps and lists the bundle of a left-out module in update and in uninstall, so no hook runs a missing file', async () => {
    const dir = await initialised();
    writeFiles(dir, { [LOCAL_SETTINGS_FILE]: local });
    configure(dir, { modules: { remove: ['format-on-edit'] } });
    const updated = await runUpdate(dir, ['--yes']);
    expect(existsSync(path.join(dir, bundle))).toBe(true);
    expect(updated.stdout).toContain(
      `  kept      ${bundle}: the kit no longer writes it, but ${held}; kept\n`,
    );
    const removed = await runUninstall(dir, ['--yes']);
    expect(removed.code).toBe(2);
    expect(existsSync(path.join(dir, bundle))).toBe(true);
    expect(removed.stdout).toContain(`  kept      ${bundle}: ${held}\n`);
  });
});

describe('uninstall removes the empty folders the kit created (#41)', () => {
  it('removes a kit skill folder the user already emptied, and the folders above it once empty', async () => {
    const dir = await initialised();
    unlinkSync(path.join(dir, '.claude/skills/why/SKILL.md'));
    const result = await runUninstall(dir, ['--yes']);
    expect(result.code).toBe(0);
    expect(existsSync(path.join(dir, '.claude'))).toBe(false);
    expect(existsSync(path.join(dir, 'docs/features'))).toBe(false);
  });

  it('leaves a folder that still holds a file of the user', async () => {
    const dir = await initialised();
    unlinkSync(path.join(dir, '.claude/skills/why/SKILL.md'));
    writeFiles(dir, { '.claude/skills/mine/SKILL.md': '# Mine\n' });
    expect((await runUninstall(dir, ['--yes'])).code).toBe(0);
    expect(existsSync(path.join(dir, '.claude/skills/why'))).toBe(false);
    expect(read(dir, '.claude/skills/mine/SKILL.md')).toBe('# Mine\n');
  });
});

describe('the uninstall plan hints at --force, and nothing after the apply does (#41)', () => {
  it('names --force in the plan while it keeps a change, and only "Kept" once the lock is gone', async () => {
    const dir = await initialised();
    edit(dir, '.claude/skills/why/SKILL.md', (text) => `${text}\nAsk Ada first.\n`);
    const result = await runUninstall(dir, ['--yes']);
    expect(result.code).toBe(2);
    expect(result.stdout).toContain(
      '  Add --verbose to list every file, or --force to remove what you changed too, after a backup.\n',
    );
    expect(result.stdout).toContain(
      '\nKept what the plan lists above; everything else the kit added is gone.\n',
    );
    expect(result.stdout.split('Done.')[1]).not.toContain('--force');
  });
});
