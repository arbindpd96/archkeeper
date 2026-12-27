import { chmodSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { stillIgnoring } from '../src/core/uninstall-ignore.js';
import { commitFiles, fixtureCopy, git, writeFiles } from './helpers.js';
import { runInit, runUninstall } from './init-helpers.js';
import { read } from './update-helpers.js';

const BODY = 'CLAUDE.local.md\n.claude/settings.local.json\n/TODO.md\n';
const NESTED = 'src/api/CLAUDE.local.md';
const reasonFor = (file: string): string =>
  `it ignores ${file}, which would show in git status without it; delete the block once you ignore it elsewhere`;

async function committedInit(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  git(dir, 'init', '-q', '-b', 'main');
  commitFiles(dir, {}, { message: 'fixture' });
  expect((await runInit(dir, ['--yes'])).code).toBe(0);
  return dir;
}

describe('which files a kit .gitignore block ignores, as git reads its lines (#41)', () => {
  it('matches a name without a slash in any folder', () => {
    expect(stillIgnoring(BODY, new Set([NESTED]))).toBe(reasonFor(NESTED));
  });

  it('matches a line with a leading or inner slash only from the root', () => {
    expect(stillIgnoring(BODY, new Set(['app/.claude/settings.local.json', 'docs/TODO.md']))).toBeUndefined();
    expect(stillIgnoring(BODY, new Set(['TODO.md']))).toBe(reasonFor('TODO.md'));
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

  it.runIf(process.platform !== 'win32' && process.getuid?.() !== 0)(
    'keeps it while a folder the search cannot read may hold one',
    async () => {
      const dir = await committedInit();
      const locked = path.join(dir, 'locked');
      mkdirSync(locked);
      chmodSync(locked, 0);
      try {
        const result = await runUninstall(dir, ['--yes']);
        expect(result.stdout).toContain(`  kept      .gitignore base: ${reasonFor('CLAUDE.local.md')}\n`);
      } finally {
        chmodSync(locked, 0o700);
      }
    },
  );
});
