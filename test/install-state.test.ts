import {
  chmodSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { plannedWrites } from '../src/cli/apply-changes.js';
import { compressed } from '../src/cli/blob-store.js';
import { baseTexts, blobNames, install, planProject } from '../src/cli/install.js';
import { PathSafetyError } from '../src/core/errors.js';
import { contentHash } from '../src/core/hash.js';
import { blobHashes } from '../src/core/lock.js';
import { canSymlink, foldsCase, tempDir, writeFiles } from './helpers.js';
import { filesUnder, fixtureTree, OPTIONS } from './install-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

const LINKS = canSymlink();
const UNREADABLE = process.platform !== 'win32' && process.getuid?.() !== 0;
const STATE = TEST_BRAND.stateDir;

describe('the kit state folders on disk', () => {
  it.runIf(LINKS).each([STATE, `${STATE}/local`, `${STATE}/local/backup`, `${STATE}/base`])(
    'refuses %s as a symlink, before writing anything',
    (folder) => {
      const dir = tempDir();
      writeFiles(dir, { 'AGENTS.md': '# Mine\n', 'vendor-cache/.gitignore': 'node_modules/\n' });
      mkdirSync(path.join(dir, path.dirname(folder)), { recursive: true });
      symlinkSync(path.join(dir, 'vendor-cache'), path.join(dir, folder), 'dir');
      const run = (): unknown => install(dir, fixtureTree(), OPTIONS);
      expect(run).toThrow(PathSafetyError);
      expect(run).toThrow(`"${folder}": the kit state folder: is refused: it is a symlink`);
      expect(filesUnder(path.join(dir, 'vendor-cache'))).toEqual(['.gitignore']);
      expect(readFileSync(path.join(dir, 'AGENTS.md'), 'utf8')).toBe('# Mine\n');
    },
  );

  it.runIf(foldsCase())(
    'refuses local/ spelled Local/ on disk, where case does not count, before writing',
    () => {
      const dir = tempDir();
      install(dir, fixtureTree(), OPTIONS);
      renameSync(path.join(dir, STATE, 'local'), path.join(dir, STATE, 'Local'));
      const before = filesUnder(dir);
      const run = (): unknown => install(dir, fixtureTree(), OPTIONS);
      expect(run).toThrow(
        `"${STATE}/local": the kit state folder: is refused: it is spelled "Local" on disk`,
      );
      expect(filesUnder(dir)).toEqual(before);
    },
  );

  it('refuses a state folder that is a file', () => {
    const dir = tempDir();
    writeFiles(dir, { [`${STATE}/base`]: 'not a folder\n' });
    expect(() => install(dir, fixtureTree(), OPTIONS)).toThrow('is refused: it is not a folder');
  });

  it.runIf(LINKS)('refuses an ignore file in local/ that is a symlink', () => {
    const dir = tempDir();
    writeFiles(dir, { 'mine.txt': '!backup\n' });
    mkdirSync(path.join(dir, STATE, 'local'), { recursive: true });
    symlinkSync(path.join(dir, 'mine.txt'), path.join(dir, STATE, 'local/.gitignore'), 'file');
    expect(() => install(dir, fixtureTree(), OPTIONS)).toThrow('is refused: it is not a regular file');
    expect(readFileSync(path.join(dir, 'mine.txt'), 'utf8')).toBe('!backup\n');
  });

  it.runIf(UNREADABLE)('reports a cleanup that fails after the lock is written as a warning', () => {
    const dir = tempDir();
    install(dir, fixtureTree(), OPTIONS);
    rmSync(path.join(dir, '.claude/rules/acmekit/guard.md'));
    const base = path.join(dir, STATE, 'base');
    chmodSync(base, 0o300);
    try {
      const { applied } = install(dir, fixtureTree(), OPTIONS);
      expect(applied.changed).toBe(true);
      expect(applied.warnings).toEqual([
        expect.stringContaining(`${STATE}/base could not be cleaned up after the lock was written`),
      ]);
      expect(readFileSync(path.join(dir, STATE, 'lock.json'), 'utf8')).toContain('"removed": [\n    {');
    } finally {
      chmodSync(base, 0o700);
    }
  });

  it('rewrites an ignore file in local/ that does not ignore everything', () => {
    const dir = tempDir();
    writeFiles(dir, { [`${STATE}/local/.gitignore`]: '*\n!backup/\n' });
    install(dir, fixtureTree(), OPTIONS);
    expect(readFileSync(path.join(dir, STATE, 'local/.gitignore'), 'utf8')).toBe('*\n');
  });

  it('counts a lock a formatter laid out anew as unchanged, so a second apply writes nothing', () => {
    const dir = tempDir();
    install(dir, fixtureTree(), OPTIONS);
    const lock = path.join(dir, STATE, 'lock.json');
    const reformatted = JSON.stringify(JSON.parse(readFileSync(lock, 'utf8')), null, 4);
    writeFileSync(lock, reformatted);
    const plan = planProject(dir, fixtureTree(), OPTIONS);
    expect(plannedWrites(realpathSync.native(dir), plan, TEST_BRAND)).toEqual([]);
    expect(install(dir, fixtureTree(), OPTIONS, plan).applied.changed).toBe(false);
    expect(readFileSync(lock, 'utf8')).toBe(reformatted);
  });

  it('removes the kit folders an update emptied once the lock is written, and keeps the state folders', () => {
    const dir = tempDir();
    const tree = fixtureTree();
    install(dir, tree, OPTIONS);
    const dropped = new Map([...tree].filter(([file]) => !file.startsWith('.claude/skills/')));
    const { applied } = install(dir, dropped, { ...OPTIONS, ownable: () => true });
    expect(applied.warnings).toEqual([]);
    expect(readdirSync(path.join(dir, '.claude')).sort()).toEqual(['hooks', 'rules', 'settings.json']);
    expect(readdirSync(path.join(dir, STATE, 'local/backup'))).toHaveLength(2);
  });
});

describe('the base copies', () => {
  it('are read only where the lock names them, however many others are planted', () => {
    const dir = tempDir();
    const { plan } = install(dir, fixtureTree(), OPTIONS);
    const planted = Array.from({ length: 300 }, (_, index) => `planted ${String(index)}\n`);
    for (const text of planted) {
      writeFileSync(path.join(dir, STATE, 'base', contentHash(text)), compressed(text));
    }
    const root = realpathSync.native(dir);
    const named = [...blobHashes(plan.lock)].sort();
    expect(named.length).toBeGreaterThan(0);
    expect([...baseTexts(root, TEST_BRAND, plan.lock).keys()].sort()).toEqual(named);
    expect(baseTexts(root, TEST_BRAND, undefined).size).toBe(0);
    // The rebuild of a conflicted lock still knows each valid copy, by its name alone.
    expect(blobNames(root, TEST_BRAND).size).toBe(named.length + planted.length);
  });
});
