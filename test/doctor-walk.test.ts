import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { doctorView } from '../src/cli/doctor-view.js';
import type { MemoryView } from '../src/core/doctor/view.js';
import { canSymlink, commitFiles, fakeBin, git, stubEnv, tempDir, tempRepo, writeFiles } from './helpers.js';

const POSIX = process.platform !== 'win32';

function viewOf(dir: string, maxEntries?: number): MemoryView {
  return doctorView(realpathSync.native(dir), tempDir(), maxEntries);
}

function addSubmodule(repo: string, folder: string, files: Record<string, string>): string {
  const sub = path.join(repo, folder);
  mkdirSync(sub, { recursive: true });
  writeFiles(sub, files);
  git(sub, 'init', '-q', '-b', 'main');
  git(sub, 'add', '-A');
  git(sub, 'commit', '-q', '-m', 'sub');
  git(repo, 'add', folder);
  return sub;
}

describe('ignored (#42)', () => {
  it('asks the repository ignore files and .git/info/exclude, never a global ignore file', () => {
    const repo = tempRepo({ '.gitignore': '*.log\n', 'kept.log': '' });
    writeFiles(repo, { '.git/info/exclude': 'local/\n', 'global-ignore': 'personal.md\n' });
    const config = path.join(tempDir(), 'config');
    writeFiles(path.dirname(config), {
      config: `[core]\n\texcludesFile = ${path.join(repo, 'global-ignore').replaceAll('\\', '/')}\n`,
    });
    stubEnv('GIT_CONFIG_GLOBAL', config);
    git(repo, 'config', 'core.excludesFile', path.join(repo, 'global-ignore'));
    git(repo, 'add', '-f', 'kept.log');
    const paths = ['a.log', 'local/x.md', 'personal.md', 'kept.log', './sub/b.log', '../out.log'];
    expect(viewOf(repo).ignored(paths)).toEqual(new Set(['a.log', 'local/x.md', './sub/b.log']));
  });

  it.skipIf(!POSIX)('matches names git quotes, reads as magic or takes for a pattern', () => {
    const names = ['é.t', 'a\nb"\\\x01\x7f\t.t', ':(top)x.t', '[x].t', '-q.t', '"q".t', ' s .t'];
    expect(viewOf(tempRepo({ '.gitignore': '*.t\n' })).ignored(names)).toEqual(new Set(names));
  });

  it.skipIf(!canSymlink())(
    'asks about the place a path through a link names, and about a link itself',
    () => {
      const repo = tempRepo({
        '.gitignore': 'real/x.md\nCLAUDE.local.md\n',
        'real/a.md': '',
        'AGENTS.md': '',
      });
      symlinkSync('real', path.join(repo, 'link'));
      symlinkSync('AGENTS.md', path.join(repo, 'CLAUDE.local.md'));
      symlinkSync('gone', path.join(repo, 'dangling'));
      symlinkSync(tempDir(), path.join(repo, 'out'));
      const paths = ['link/x.md', 'link/a.md', 'CLAUDE.local.md', 'dangling/a.md', 'out/a.md'];
      expect(viewOf(repo).ignored(paths)).toEqual(new Set(['link/x.md', 'CLAUDE.local.md']));
    },
  );

  it('counts a path in a submodule, from the repository root and from a package', () => {
    const repo = tempRepo({ 'app/.gitignore': 'tmp/\n' });
    addSubmodule(repo, 'app/one', { 'a.md': '' });
    addSubmodule(repo, 'app/two', { 'a.md': '' });
    const app = ['one/a.md', 'one/b.md', 'two/c/d.md', 'tmp/x', 'b.md'];
    expect(viewOf(path.join(repo, 'app')).ignored(app)).toEqual(new Set(app.slice(0, 4)));
    const root = app.map((file) => `app/${file}`);
    expect(viewOf(repo).ignored(root)).toEqual(new Set(root.slice(0, 4)));
  });

  it('answers for more paths than one command line holds', () => {
    const paths = Array.from({ length: 3_000 }, (_, index) => `${'d'.repeat(80)}/${String(index)}.log`);
    expect(viewOf(tempRepo({ '.gitignore': '*7.log\n' })).ignored(paths)?.size).toBe(300);
  });

  it('ignores nothing outside a repository, and cannot tell without git or with a broken one', () => {
    const plain = tempDir();
    const broken = tempRepo({ 'a.md': '' });
    writeFiles(broken, { '.git/config': '[core\n' });
    expect(viewOf(plain).ignored(['a.md'])).toEqual(new Set());
    expect(viewOf(broken).ignored(['a.md'])).toBeUndefined();
    const repo = tempRepo({ '.gitignore': 'a.md\n' });
    stubEnv('PATH', '');
    expect(viewOf(repo).ignored(['a.md'])).toBeUndefined();
  });
});

describe('git started by the view', () => {
  it.each([
    ['filter.evil.clean', 'cat'],
    ['filter.evil.process', 'cat'],
    ['extensions.partialClone', 'origin'],
    ['remote.origin.promisor', 'true'],
  ])('is never asked what is ignored where the repository sets %s', (key, value) => {
    const repo = tempRepo({ '.gitignore': 'tmp/\n', 'a.md': '' });
    writeFiles(repo, { 'tmp/b.md': '' });
    git(repo, 'config', key, value);
    const view = viewOf(repo);
    expect(view.ignored(['tmp/b.md'])).toBeUndefined();
    expect(view.walk().files).toEqual(['.gitignore', 'a.md', 'tmp/b.md']);
  });

  it.skipIf(!POSIX)('runs only config and check-ignore, and check-ignore only once config is safe', () => {
    const log = path.join(tempDir(), 'log');
    const script = (exit: number): string =>
      `#!/bin/sh\necho "$*" >> '${log}'\ncase "$*" in *--get-regexp*) exit ${String(exit)};; esac\nexit 1\n`;
    const repo = tempRepo({ 'src/a.md': '' });
    const commands = (exit: number): string[] => {
      writeFiles(path.dirname(log), { log: '' });
      stubEnv('PATH', fakeBin('git', script(exit)));
      const view = viewOf(repo);
      view.ignored(['src/a.md']);
      view.walk();
      return readFileSync(log, 'utf8').split('\n').filter(Boolean);
    };
    const safe = commands(1);
    expect(safe.filter((line) => line.includes('check-ignore')).length).toBeGreaterThan(1);
    for (const line of safe) {
      expect(line).toMatch(
        /^--no-optional-locks -c core\.fsmonitor=false (?:config --show-scope|-c core\.excludesFile= )/,
      );
    }
    expect(commands(2).filter((line) => line.includes('check-ignore'))).toEqual([]);
  });

  it('starts no program the repository config, its hooks or the project names', () => {
    const marker = path.join(tempDir(), 'ran').replaceAll('\\', '/');
    const evil = `#!/bin/sh\ntouch '${marker}'\n`;
    const repo = tempRepo({ '.gitignore': 'tmp/\n', '.gitattributes': '* diff=evil filter=evil\n' });
    const hooks = ['post-index-change', 'pre-commit', 'fsmonitor-watchman', 'reference-transaction'];
    writeFiles(repo, { git: evil, 'git.exe': evil, 'tmp/a': '' });
    writeFiles(path.join(repo, '.git/hooks'), Object.fromEntries(hooks.map((name) => [name, evil])));
    for (const name of ['git', 'git.exe', ...hooks.map((hook) => `.git/hooks/${hook}`)]) {
      chmodSync(path.join(repo, name), 0o755);
    }
    const keys = ['core.fsmonitor', 'core.pager', 'pager.check-ignore', 'core.sshCommand', 'core.editor'];
    for (const key of [...keys, 'diff.evil.textconv', 'credential.helper', 'alias.check-ignore']) {
      git(repo, 'config', key, key.startsWith('alias') ? `!touch '${marker}'` : `touch '${marker}'`);
    }
    stubEnv('PATH', ['', '.', repo, process.env.PATH ?? ''].join(path.delimiter));
    const view = viewOf(repo);
    expect(view.ignored(['tmp/a'])).toEqual(new Set(['tmp/a']));
    expect(view.walk().files).not.toContain('tmp/a');
    expect(existsSync(marker)).toBe(false);
  });
});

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
});
