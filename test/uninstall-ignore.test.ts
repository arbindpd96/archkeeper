import * as fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { presentIgnoreTargets } from '../src/cli/project-files.js';
import { planInstall } from '../src/core/plan.js';
import { stillIgnoring } from '../src/core/uninstall-ignore.js';
import { commitFiles, fixtureCopy, git, tempDir, writeFiles } from './helpers.js';
import { runInit, runUninstall } from './init-helpers.js';
import { applied, blockEntry, CONTEXT, snapshotOf, TEST_BRAND, treeOf } from './plan-fixtures.js';
import { read } from './update-helpers.js';

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof fs>();
  return { ...actual, readdirSync: vi.fn(actual.readdirSync) };
});

const BODY = 'CLAUDE.local.md\n.claude/settings.local.json\n/TODO.md\n';
const NESTED = 'src/api/CLAUDE.local.md';
const reasonFor = (file: string): string =>
  `it ignores ${file}, which would show in git status without it; delete the block once you ignore it elsewhere`;
const UNSEARCHED =
  'it ignores CLAUDE.local.md in any folder, and the kit could not search every folder for one, which would show in git status without it; delete the block once you ignore it elsewhere';

async function committedInit(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  git(dir, 'init', '-q', '-b', 'main');
  commitFiles(dir, {}, { message: 'fixture' });
  expect((await runInit(dir, ['--yes'])).code).toBe(0);
  return dir;
}

describe('which files a kit .gitignore block ignores, as git reads its lines (#41)', () => {
  it('matches a name without a slash in any folder', () => {
    expect(stillIgnoring(BODY, new Map([[NESTED, 'found']]))).toBe(reasonFor(NESTED));
  });

  it('matches a line with a leading or inner slash only from the root', () => {
    expect(
      stillIgnoring(
        BODY,
        new Map([
          ['app/.claude/settings.local.json', 'found'],
          ['docs/TODO.md', 'found'],
        ]),
      ),
    ).toBeUndefined();
    expect(stillIgnoring(BODY, new Map([['TODO.md', 'found']]))).toBe(reasonFor('TODO.md'));
  });
});

describe('uninstall keeps the .gitignore block while a CLAUDE.local.md sits below the root (#41)', () => {
  it('lists the nested file in the reason, so git status never shows it', async () => {
    const dir = await committedInit();
    writeFiles(dir, { [NESTED]: '# My notes\n' });
    const result = await runUninstall(dir, ['--yes']);
    expect(result.code).toBe(2);
    expect(result.stdout).toContain(`  kept      .gitignore base: ${reasonFor(NESTED)}\n`);
    expect(read(dir, '.gitignore')).toContain('CLAUDE.local.md\n');
    expect(git(dir, 'status', '--porcelain', '--untracked-files=all')).not.toContain('CLAUDE.local.md');
  });

  it('keeps it for a name in another case, which git ignores where case does not count', async () => {
    const dir = await committedInit();
    git(dir, 'config', 'core.ignorecase', 'true');
    writeFiles(dir, { 'src/api/claude.local.md': '# My notes\n' });
    const result = await runUninstall(dir, ['--yes']);
    expect(result.stdout).toContain(`  kept      .gitignore base: ${reasonFor('src/api/claude.local.md')}\n`);
    expect(git(dir, 'status', '--porcelain', '--untracked-files=all')).not.toContain('claude.local.md');
  });

  it.each(['true', 'false'])(
    'goes on past a name in another case to the exact one, with core.ignorecase %s',
    async (ignoreCase) => {
      const dir = await committedInit();
      git(dir, 'config', 'core.ignorecase', ignoreCase);
      writeFiles(dir, { 'a/claude.local.md': '# Notes\n', 'b/CLAUDE.local.md': '# My notes\n' });
      const result = await runUninstall(dir, ['--yes']);
      expect(result.stdout).toContain('it ignores a/claude.local.md and b/CLAUDE.local.md, which would show');
      const status = git(dir, 'status', '--porcelain', '--untracked-files=all');
      expect(status).not.toContain('b/CLAUDE.local.md');
      expect(status.includes('a/claude.local.md')).toBe(ignoreCase === 'false');
    },
  );

  it('counts the name as unsearched past the folders the search reads, and says so in the reason', () => {
    const tree = treeOf(['.gitignore', blockEntry('base', 'CLAUDE.local.md\n')]);
    const plan = planInstall(tree, snapshotOf(), undefined, CONTEXT);
    const dir = tempDir();
    fs.mkdirSync(path.join(dir, 'src'));
    const [folder] = fs.readdirSync(dir, { withFileTypes: true });
    // The root lists its one folder many times over, since making and deleting thousands is slow on a busy machine.
    const searchBelow = (folders: number): ReturnType<typeof presentIgnoreTargets> => {
      const listing = vi.mocked<(folder: string) => unknown[]>(fs.readdirSync);
      listing.mockReturnValueOnce(Array<unknown>(folders).fill(folder));
      return presentIgnoreTargets(dir, plan.lock, applied(snapshotOf(), plan), TEST_BRAND);
    };
    expect([...searchBelow(4999)]).toEqual([]);
    const present = searchBelow(5000);
    expect([...present]).toEqual([['CLAUDE.local.md', 'unsearched']]);
    expect(stillIgnoring(BODY, present)).toBe(UNSEARCHED);
  });

  it.runIf(process.platform !== 'win32' && process.getuid?.() !== 0).each([
    ['keeps it while a folder the search cannot read may hold one', {}, UNSEARCHED],
    [
      'names both a file it found and a name it could not search every folder for',
      { '.claude/settings.local.json': '{}\n' },
      'it ignores .claude/settings.local.json, and may ignore CLAUDE.local.md in a folder the kit could not search, which would show in git status without it; delete the block once you ignore them elsewhere',
    ],
  ] as [string, Record<string, string>, string][])('%s', async (_name, files, reason) => {
    const dir = await committedInit();
    const locked = path.join(dir, 'locked');
    writeFiles(dir, files);
    fs.mkdirSync(locked);
    fs.chmodSync(locked, 0);
    try {
      const result = await runUninstall(dir, ['--yes']);
      expect(result.stdout).toContain(`  kept      .gitignore base: ${reason}\n`);
    } finally {
      fs.chmodSync(locked, 0o700);
    }
  });
});
