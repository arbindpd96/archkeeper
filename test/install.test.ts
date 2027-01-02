import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPlan } from '../src/cli/apply.js';
import { install, planProject } from '../src/cli/install.js';
import { ApplyError, LockError } from '../src/core/errors.js';
import { readLock } from '../src/core/lock.js';
import { tempDir, writeFiles } from './helpers.js';
import { filesUnder, fixtureTree, OPTIONS, projectText } from './install-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

const STATE = TEST_BRAND.stateDir;
const LOCK = `${STATE}/lock.json`;

const USER_SETTINGS = [
  '{',
  '  // Team settings, reviewed in PRs.',
  '  "model": "opus",',
  '  "permissions": {',
  '    "deny": ["Read(**/.env)"],',
  '  },',
  '}',
  '',
].join('\n');

// The files that hold `text`, ignored, hidden and binary ones included, or undefined where ripgrep is not installed.
// CI sets REQUIRE_RIPGREP on one of its machines, so the search never goes missing there.
function ripgrepMatches(dir: string, text: string): string[] | undefined {
  const run = spawnSync('rg', ['-uuu', '--files-with-matches', '--fixed-strings', text, '.'], {
    cwd: dir,
    encoding: 'utf8',
  });
  if (run.error !== undefined && process.env.REQUIRE_RIPGREP === '1') throw run.error;
  if (run.error !== undefined) return undefined;
  return run.stdout
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => line.replace(/^\.[/\\]/, '').replaceAll('\\', '/'));
}

function backups(dir: string): string[] {
  return readdirSync(path.join(dir, STATE, 'local/backup')).sort();
}

describe('install into a fresh project', () => {
  it('writes the rendered tree, the base blobs and the lock, as the snapshot shows', async () => {
    const dir = tempDir();
    const result = install(dir, fixtureTree(), OPTIONS);
    expect(result.applied.changed).toBe(true);
    await expect(projectText(dir)).toMatchFileSnapshot('__snapshots__/install-fresh.txt');
  });

  it('writes nothing on a second run, which plans only skips', () => {
    const dir = tempDir();
    install(dir, fixtureTree(), OPTIONS);
    const before = projectText(dir);
    const runs = backups(dir);
    const again = install(dir, fixtureTree(), OPTIONS);
    expect(again.applied).toEqual({ changed: false, warnings: [] });
    expect(again.plan.ops.filter((op) => op.kind !== 'skip')).toEqual([]);
    expect(projectText(dir)).toBe(before);
    expect(backups(dir)).toEqual(runs);
  });
});

describe('install on first contact with existing files', () => {
  function userProject(): string {
    const dir = tempDir();
    writeFiles(dir, {
      'CLAUDE.md': '# My project\r\n\r\nBuild with make.\r\n',
      'AGENTS.md': '# Agents\n\nBe kind.\n',
      '.claude/settings.json': USER_SETTINGS,
      '.claude/rules/acmekit/guard.md': 'My own guard rule.\n',
      '.claude/hooks/acmekit/guard.mjs': "export const guard = 'guard';\n",
      '.gitignore': 'node_modules/\n',
    });
    return dir;
  }

  it('adopts identical files, keeps different ones with a sidecar and merges blocks and JSON', async () => {
    const dir = userProject();
    install(dir, fixtureTree(), OPTIONS);
    await expect(projectText(dir)).toMatchFileSnapshot('__snapshots__/install-first-contact.txt');
  });

  it('records base null for a different file at an owned path and a pending sidecar', () => {
    const dir = userProject();
    const { plan } = install(dir, fixtureTree(), OPTIONS);
    expect(plan.lock.files.get('.claude/rules/acmekit/guard.md')).toMatchObject({ base: null });
    expect(plan.lock.files.get('.claude/rules/acmekit/guard.md')?.pending).toMatch(/^[0-9a-f]{64}$/);
    expect(plan.lock.json.get('.claude/settings.json')?.has('permissions.deny Read(**/.env)')).toBe(false);
  });

  it('writes nothing on a second run', () => {
    const dir = userProject();
    install(dir, fixtureTree(), OPTIONS);
    const before = projectText(dir);
    expect(install(dir, fixtureTree(), OPTIONS).applied.changed).toBe(false);
    expect(projectText(dir)).toBe(before);
  });
});

describe('user deletions', () => {
  it('are recorded in removed[] and never recreated', () => {
    const dir = tempDir();
    install(dir, fixtureTree(), OPTIONS);
    rmSync(path.join(dir, '.claude/rules/acmekit/python.md'));
    writeFileSync(path.join(dir, 'AGENTS.md'), '# Only mine now\n');
    const second = install(dir, fixtureTree(), OPTIONS);
    expect(second.plan.lock.removed).toEqual([
      { path: '.claude/rules/acmekit/python.md' },
      { path: 'AGENTS.md', blockId: 'guard' },
      { path: 'AGENTS.md', blockId: 'principles' },
    ]);
    expect(filesUnder(dir)).not.toContain('.claude/rules/acmekit/python.md');
    expect(readFileSync(path.join(dir, 'AGENTS.md'), 'utf8')).toBe('# Only mine now\n');
    expect(install(dir, fixtureTree(), OPTIONS).applied.changed).toBe(false);
  });

  it('take back the hook registrations of a script the user deleted', () => {
    const dir = tempDir();
    install(dir, fixtureTree(), OPTIONS);
    const settings = path.join(dir, '.claude/settings.json');
    expect(readFileSync(settings, 'utf8')).toContain('guard.mjs');
    rmSync(path.join(dir, '.claude/hooks/acmekit/guard.mjs'));
    install(dir, fixtureTree(), OPTIONS);
    expect(readFileSync(settings, 'utf8')).not.toContain('guard.mjs');
    expect(install(dir, fixtureTree(), OPTIONS).applied.changed).toBe(false);
  });
});

describe('the state folder', () => {
  it('holds nothing Claude Code would load as instructions or find in a search', () => {
    const dir = tempDir();
    writeFiles(dir, { 'AGENTS.md': '# Agents\n' });
    install(dir, fixtureTree(), OPTIONS);
    writeFileSync(path.join(dir, 'AGENTS.md'), '# Agents, edited\n');
    install(dir, fixtureTree(), OPTIONS);
    const state = filesUnder(path.join(dir, STATE));
    expect(state.length).toBeGreaterThan(5);
    for (const file of state) {
      const name = path.basename(file).toLowerCase();
      expect(['claude.md', 'claude.local.md', 'agents.md', 'skill.md'], file).not.toContain(name);
      expect(file.split('/'), file).not.toContain('.claude');
      expect(name.endsWith('.md'), file).toBe(false);
    }
    const unique = 'Run shell scripts through the guard';
    expect(readFileSync(path.join(dir, '.claude/rules/acmekit/guard.md'), 'utf8')).toContain(unique);
    for (const file of state) {
      expect(readFileSync(path.join(dir, STATE, file)).includes(unique), file).toBe(false);
    }
    const found = ripgrepMatches(dir, unique);
    if (found !== undefined) {
      expect(found).toContain('.claude/rules/acmekit/guard.md');
      expect(found.filter((file) => file.startsWith(STATE))).toEqual([]);
    }
  });

  it('ignores local/ with its own .gitignore and keeps backups private', () => {
    const dir = tempDir();
    writeFiles(dir, { 'AGENTS.md': '# Agents\n' });
    const { applied } = install(dir, fixtureTree(), OPTIONS);
    expect(readFileSync(path.join(dir, STATE, 'local/.gitignore'), 'utf8')).toBe('*\n');
    const run = path.join(dir, applied.backup ?? '');
    const manifest = JSON.parse(readFileSync(path.join(run, 'manifest.json'), 'utf8')) as {
      paths: Record<string, { type: string; blob?: string }>;
    };
    expect(manifest.paths['AGENTS.md']?.type).toBe('file');
    expect(manifest.paths['CLAUDE.md']).toEqual({ type: 'absent' });
    expect(manifest.paths[LOCK]).toEqual({ type: 'absent' });
    if (process.platform !== 'win32') {
      for (const name of readdirSync(run)) {
        expect(statSync(path.join(run, name)).mode & 0o777, name).toBe(0o600);
      }
      expect(statSync(run).mode & 0o777).toBe(0o700);
      expect(statSync(path.join(dir, STATE, 'local')).mode & 0o777).toBe(0o700);
      expect(statSync(path.join(dir, STATE)).mode & 0o077).not.toBe(0);
    }
  });

  it('keeps the last 3 backup runs', () => {
    const dir = tempDir();
    for (let run = 0; run < 5; run += 1) {
      writeFiles(dir, { 'AGENTS.md': `# Agents ${String(run)}\n` });
      rmSync(path.join(dir, LOCK), { force: true });
      install(dir, fixtureTree(), OPTIONS);
    }
    expect(backups(dir)).toHaveLength(3);
  });

  it('never prunes the backup of the run that made it, however quick the runs', () => {
    const dir = tempDir();
    for (let run = 0; run < 5; run += 1) {
      writeFiles(dir, { 'AGENTS.md': `# Agents ${String(run)}\n` });
      rmSync(path.join(dir, LOCK), { force: true });
      const { applied } = install(dir, fixtureTree(), OPTIONS);
      expect(existsSync(path.join(dir, applied.backup ?? 'none')), `run ${String(run)}`).toBe(true);
    }
  });

  it('removes a base blob once no lock entry references it', () => {
    const dir = tempDir();
    const tree = fixtureTree();
    install(dir, tree, OPTIONS);
    const blobs = filesUnder(path.join(dir, STATE, 'base'));
    const smaller = new Map([...tree].filter(([file]) => file !== '.claude/skills/why/SKILL.md'));
    install(dir, smaller, { ...OPTIONS, ownable: () => true });
    const left = filesUnder(path.join(dir, STATE, 'base'));
    expect(left).toHaveLength(blobs.length - 1);
    expect(filesUnder(dir)).not.toContain('.claude/skills/why/SKILL.md');
  });
});

describe('a plan applied after the project changed', () => {
  it('tells of each file before it writes it, and puts all of them back when the listener stops the run', () => {
    const dir = tempDir();
    writeFiles(dir, { '.claude/settings.json': USER_SETTINGS });
    const heard: string[] = [];
    const onWrite = (file: string): void => {
      heard.push(file);
      if (file === LOCK) throw new Error('stopped');
    };
    expect(() => install(dir, fixtureTree(), { ...OPTIONS, onWrite })).toThrow(ApplyError);
    expect(heard).toContain('.claude/settings.json');
    expect(heard.at(-1)).toBe(LOCK);
    expect(readFileSync(path.join(dir, '.claude/settings.json'), 'utf8')).toBe(USER_SETTINGS);
    expect(heard.filter((file) => existsSync(path.join(dir, file)))).toEqual(['.claude/settings.json']);
  });

  it('refuses to overwrite a file edited since planning, and writes nothing', () => {
    const dir = tempDir();
    writeFiles(dir, { 'AGENTS.md': '# Agents\n' });
    const plan = planProject(dir, fixtureTree(), OPTIONS);
    writeFileSync(path.join(dir, 'AGENTS.md'), '# Agents, edited while the plan waited\n');
    expect(() => applyPlan(dir, plan, TEST_BRAND)).toThrow(ApplyError);
    expect(() => applyPlan(dir, plan, TEST_BRAND)).toThrow('AGENTS.md: changed after the plan was made');
    expect(readFileSync(path.join(dir, 'AGENTS.md'), 'utf8')).toBe(
      '# Agents, edited while the plan waited\n',
    );
    expect(filesUnder(dir)).toEqual(['AGENTS.md']);
  });

  it('refuses to replace a file created where the plan found none', () => {
    const dir = tempDir();
    const plan = planProject(dir, fixtureTree(), OPTIONS);
    writeFiles(dir, { 'CLAUDE.md': '# Mine, written while the plan waited\n' });
    expect(() => applyPlan(dir, plan, TEST_BRAND)).toThrow('CLAUDE.md: changed after the plan was made');
  });

  it('refuses to replace a lock that a newer kit wrote since planning', () => {
    const dir = tempDir();
    install(dir, fixtureTree(), OPTIONS);
    const plan = planProject(dir, fixtureTree(), OPTIONS);
    const lock = path.join(dir, LOCK);
    const newer = readFileSync(lock, 'utf8').replace('"version": "1.0.0"', '"version": "9.0.0"');
    writeFileSync(lock, newer);
    expect(() => applyPlan(dir, plan, TEST_BRAND)).toThrow(`${LOCK}: changed after the plan was made`);
    expect(readFileSync(lock, 'utf8')).toBe(newer);
  });

  it('refuses to replace a lock written where the plan found none', () => {
    const dir = tempDir();
    const plan = planProject(dir, fixtureTree(), OPTIONS);
    writeFiles(dir, { [LOCK]: plan.lockText.replace('"version": "1.0.0"', '"version": "9.0.0"') });
    expect(() => applyPlan(dir, plan, TEST_BRAND)).toThrow(`${LOCK}: changed after the plan was made`);
    expect(filesUnder(dir)).toEqual([LOCK]);
  });
});

describe('the lock on disk', () => {
  it('refuses a lock from a newer lockfile version before writing anything', () => {
    const dir = tempDir();
    writeFiles(dir, { [LOCK]: '{ "lockfileVersion": 2 }\n' });
    expect(() => install(dir, fixtureTree(), OPTIONS)).toThrow(LockError);
    expect(filesUnder(dir)).toEqual([LOCK]);
  });

  it('rebuilds a lock left with conflict markers and writes it clean', () => {
    const dir = tempDir();
    install(dir, fixtureTree(), OPTIONS);
    const lock = readFileSync(path.join(dir, LOCK), 'utf8');
    writeFileSync(path.join(dir, LOCK), `<<<<<<< HEAD\n${lock}=======\n${lock}>>>>>>> other\n`);
    const plan = planProject(dir, fixtureTree(), OPTIONS);
    expect(plan.writes.size).toBe(0);
    install(dir, fixtureTree(), OPTIONS);
    expect(readFileSync(path.join(dir, LOCK), 'utf8')).toBe(lock);
    expect(readLock(lock, OPTIONS.kit, TEST_BRAND).conflicted).toBe(false);
  });

  it('reads a lock checked out with CRLF as unchanged, and writes nothing', () => {
    const dir = tempDir();
    install(dir, fixtureTree(), OPTIONS);
    const lock = path.join(dir, LOCK);
    writeFileSync(lock, readFileSync(lock, 'utf8').replaceAll('\n', '\r\n'));
    const runs = backups(dir);
    expect(install(dir, fixtureTree(), OPTIONS).applied.changed).toBe(false);
    expect(readFileSync(lock, 'utf8')).toContain('\r\n');
    expect(backups(dir)).toEqual(runs);
  });

  it('reads files checked out with CRLF as unchanged', () => {
    const dir = tempDir();
    install(dir, fixtureTree(), OPTIONS);
    const rule = path.join(dir, '.claude/rules/acmekit/guard.md');
    writeFileSync(rule, readFileSync(rule, 'utf8').replaceAll('\n', '\r\n'));
    expect(install(dir, fixtureTree(), OPTIONS).applied.changed).toBe(false);
  });
});
