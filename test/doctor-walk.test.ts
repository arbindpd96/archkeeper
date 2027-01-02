import { spawnSync } from 'node:child_process';
import { realpathSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { doctorView } from '../src/cli/doctor-view.js';
import type { MemoryView } from '../src/core/doctor/view.js';
import { addSubmodule, canSymlink, commitFiles, git, tempDir, tempRepo, writeFiles } from './helpers.js';

function viewOf(dir: string, maxEntries?: number): MemoryView {
  return doctorView(realpathSync.native(dir), tempDir(), maxEntries);
}

describe('walk', () => {
  it('leaves out ignored folders, .git, dependencies and build output, and is walked once', () => {
    const repo = tempRepo({ '.gitignore': 'tmp/\n', 'src/deep/a.ts': '', 'b.md': '' });
    writeFiles(repo, { 'tmp/x': '', 'node_modules/p/i.js': '', 'src/dist/o.js': '', 'pkg/tmp/x': '' });
    const view = viewOf(repo);
    const walk = view.walk();
    expect(walk).toEqual({ files: ['.gitignore', 'b.md', 'src/deep/a.ts'], capped: false, unread: [] });
    expect(view.walk()).toBe(walk);
  });

  it.skipIf(!canSymlink())('neither follows nor lists a link, so a loop ends', () => {
    const dir = tempDir();
    writeFiles(dir, { 'src/a.md': '' });
    symlinkSync('..', path.join(dir, 'src/up'));
    symlinkSync('a.md', path.join(dir, 'src/b.md'));
    expect(viewOf(dir).walk().files).toEqual(['src/a.md']);
  });

  it('stops at its cap, and says so only past it', () => {
    const dir = tempDir();
    writeFiles(dir, { 'a/1.md': '', 'a/2.md': '', 'a/3.md': '', 'b.md': '' });
    expect(viewOf(dir, 5).walk()).toMatchObject({ capped: false });
    const capped = viewOf(dir, 4).walk();
    expect(capped.capped).toBe(true);
    expect(capped.files.length).toBeLessThan(4);
    expect(viewOf(dir, 1).walk().files.length).toBeLessThan(2);
  });

  it('walks a submodule whole, and a project whose own folder is ignored', () => {
    const repo = tempRepo({ '.gitignore': 'scratch/\n' });
    addSubmodule(repo, 'sub', { 'a/b/c/d.md': '', 'e.md': '' });
    writeFiles(repo, { 'scratch/app/src/a.md': '' });
    expect(viewOf(repo).walk().files).toEqual(['.gitignore', 'sub/a/b/c/d.md', 'sub/e.md']);
    expect(viewOf(path.join(repo, 'scratch/app')).walk().files).toEqual(['src/a.md']);
  });

  it('enters a folder with a tracked file although a pattern names it', () => {
    const repo = tempRepo({ '.gitignore': 'gen/\n' });
    writeFiles(repo, { 'gen/kept.md': '' });
    git(repo, 'add', '-f', 'gen/kept.md');
    commitFiles(repo, {}, { message: 'keep one' });
    expect(viewOf(repo).walk().files).toContain('gen/kept.md');
  });

  it('finds the same among so many folders that it lists the tracked files first', () => {
    const many = Array.from({ length: 101 }, (_, at) => [`m${String(at)}/deep/a.md`, ''] as const);
    const repo = tempRepo({ '.gitignore': 'tmp/\ngen/\n', ...Object.fromEntries(many) });
    addSubmodule(repo, 'sub', { 'tmp/a.md': '' });
    writeFiles(repo, {
      'gen/kept.md': '',
      'tmp/x.md': '',
      'm1/tmp/x.md': '',
      'new/a.md': '',
      'm2/new/a.md': '',
    });
    git(repo, 'add', '-f', 'gen/kept.md');
    const { files } = viewOf(repo).walk();
    const others = files.filter((file) => !file.endsWith('/deep/a.md'));
    expect(files).toHaveLength(others.length + many.length);
    expect(others).toEqual(['.gitignore', 'gen/kept.md', 'm2/new/a.md', 'new/a.md', 'sub/tmp/a.md']);
  });

  it.each([
    ['one name of very many folders', 1, 200_000],
    ['very many names of many folders', 20_000, 490],
  ])('ends where the index of a downloaded project holds %s', (_name, names, folders) => {
    const many = Array.from({ length: 101 }, (_, at) => [`m${String(at)}/a.md`, ''] as const);
    const repo = tempRepo(Object.fromEntries(many));
    const entry = (at: number): string =>
      `100644 ${'1'.repeat(40)} 0\tn${String(at)}/${'a/'.repeat(folders)}x\n`;
    const input = Array.from({ length: names }, (_, at) => entry(at)).join('');
    expect(spawnSync('git', ['update-index', '--index-info'], { cwd: repo, input }).status).toBe(0);
    expect(viewOf(repo).walk().files).toHaveLength(many.length);
  });
});
