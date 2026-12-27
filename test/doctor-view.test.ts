import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  truncateSync,
} from 'node:fs';
import path from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { doctorView } from '../src/cli/doctor-view.js';
import { canSymlink, foldsCase, tempDir, writeFiles } from './helpers.js';

const linksWork = canSymlink();
const POSIX = process.platform !== 'win32';
const PERMISSIONS = POSIX && process.getuid?.() !== 0;

function realTemp(files: Record<string, string> = {}): string {
  const dir = realpathSync.native(tempDir());
  writeFiles(dir, files);
  return dir;
}

function lock(absolute: string): void {
  const { mode } = lstatSync(absolute);
  chmodSync(absolute, 0);
  onTestFinished(() => {
    chmodSync(absolute, mode);
  });
}

// Every path below a folder with its kind, times, mode and content, to show that nothing was written.
function stateOf(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .sort()
    .map((name) => {
      const file = path.join(dir, name);
      const stats = lstatSync(file);
      const content = stats.isFile() ? readFileSync(file, 'base64') : '';
      return [name, stats.mode, stats.mtimeMs, stats.ctimeMs, stats.size, content].join(' ');
    });
}

describe('doctorView links', () => {
  it.skipIf(!linksWork)('follows a link inside the project, to a file and through a folder', () => {
    const root = realTemp({ 'AGENTS.md': '# Agents\n', 'guide/a.md': 'a\n' });
    symlinkSync('AGENTS.md', path.join(root, 'CLAUDE.md'));
    symlinkSync('guide', path.join(root, 'docs'));
    const view = doctorView(root, realTemp());
    expect(view.real('CLAUDE.md')).toEqual({ kind: 'file', path: 'AGENTS.md' });
    expect(view.read('CLAUDE.md')).toBe('# Agents\n');
    expect(view.real('docs/a.md')).toEqual({ kind: 'file', path: 'guide/a.md' });
    expect(view.read('docs/a.md')).toBe('a\n');
    expect(view.listing('docs')).toEqual({ kind: 'listed', names: ['a.md'] });
  });

  it.skipIf(!linksWork)('reads nothing through a link that leaves the project', () => {
    const outside = realTemp({ 'secret.md': 'secret\n' });
    const root = realTemp();
    symlinkSync(path.join(outside, 'secret.md'), path.join(root, 'CLAUDE.md'));
    symlinkSync(outside, path.join(root, 'docs'));
    const view = doctorView(root, realTemp());
    for (const file of ['CLAUDE.md', 'docs/secret.md', 'docs/none.md']) {
      expect(view.real(file)).toEqual({ kind: 'outside' });
      expect([view.read(file), view.bytes(file), view.size(file)]).toEqual([undefined, undefined, undefined]);
    }
    expect(view.listing('docs')).toEqual({ kind: 'outside' });
    expect(view.list('docs')).toEqual([]);
  });

  it.skipIf(!linksWork)('says a dangling link and a link loop are missing', () => {
    const root = realTemp();
    symlinkSync('gone.md', path.join(root, 'CLAUDE.md'));
    symlinkSync('b', path.join(root, 'a'));
    symlinkSync('a', path.join(root, 'b'));
    const view = doctorView(root, realTemp());
    for (const file of ['CLAUDE.md', 'a', 'a/x.md']) {
      expect(view.real(file)).toEqual({ kind: 'missing' });
      expect(view.read(file)).toBeUndefined();
    }
  });

  it('reads no path written as leaving the project', () => {
    const parent = realTemp({ 'secret.md': 'secret\n', 'app/a.md': 'a\n' });
    const view = doctorView(path.join(parent, 'app'), realTemp());
    for (const file of ['../secret.md', 'x/../../secret.md', '..', path.join(parent, 'secret.md')]) {
      expect(view.real(file).kind).not.toBe('file');
      expect(view.read(file)).toBeUndefined();
    }
    expect(view.read('./x/../a.md')).toBe('a\n');
  });
});

describe('doctorView lookup', () => {
  it('matches each segment in its exact letter case', () => {
    const root = realTemp({ 'Docs/Guide.md': 'x\n' });
    const view = doctorView(root, realTemp());
    expect(lstatSync(path.join(root, 'docs/guide.md'), { throwIfNoEntry: false }) !== undefined).toBe(
      foldsCase(),
    );
    expect(view.real('Docs/Guide.md')).toEqual({ kind: 'file', path: 'Docs/Guide.md' });
    for (const file of ['docs/Guide.md', 'Docs/guide.md']) {
      expect(view.real(file)).toEqual({ kind: 'missing' });
      expect(view.read(file)).toBeUndefined();
    }
  });

  it('tells an absent folder, an empty one and a file apart', () => {
    const root = realTemp({ 'a.md': 'a\n' });
    mkdirSync(path.join(root, 'empty'));
    const view = doctorView(root, realTemp());
    expect(view.listing('empty')).toEqual({ kind: 'listed', names: [] });
    expect(view.listing('none')).toEqual({ kind: 'absent' });
    expect(view.listing('a.md')).toEqual({ kind: 'absent' });
    expect(view.real('a.md/b')).toEqual({ kind: 'missing' });
    expect(view.real('')).toEqual({ kind: 'folder', path: '' });
  });

  it.skipIf(!PERMISSIONS)('says a folder it may not list is refused, never empty or missing', () => {
    const root = realTemp({ 'shut/a.md': 'a\n', 'src/a.ts': '' });
    lock(path.join(root, 'shut'));
    const view = doctorView(root, realTemp());
    expect(view.listing('shut')).toEqual({ kind: 'refused' });
    expect(view.real('shut/a.md')).toEqual({ kind: 'unreadable' });
    expect(view.read('shut/a.md')).toBeUndefined();
    expect(view.walk()).toEqual({ files: ['src/a.ts'], capped: false, unread: ['shut'] });
  });
});

describe('doctorView reads', () => {
  it.skipIf(!PERMISSIONS)('still shows a file it may not read, with no text', () => {
    const root = realTemp({ 'CLAUDE.md': 'x\n' });
    lock(path.join(root, 'CLAUDE.md'));
    const view = doctorView(root, realTemp());
    expect(view.real('CLAUDE.md')).toEqual({ kind: 'file', path: 'CLAUDE.md' });
    expect([view.read('CLAUDE.md'), view.bytes('CLAUDE.md')]).toEqual([undefined, undefined]);
  });

  it.skipIf(!POSIX)('never opens a FIFO, by its name or through a link', { timeout: 5_000 }, () => {
    const root = realTemp();
    execFileSync('mkfifo', [path.join(root, 'CLAUDE.md')]);
    symlinkSync('CLAUDE.md', path.join(root, 'AGENTS.md'));
    const view = doctorView(root, realTemp());
    for (const file of ['CLAUDE.md', 'AGENTS.md']) {
      expect(view.real(file)).toEqual({ kind: 'other', path: 'CLAUDE.md' });
      expect([view.read(file), view.bytes(file), view.size(file)]).toEqual([undefined, undefined, undefined]);
    }
    expect(view.walk().files).toEqual([]);
  });

  it('gives the size of a very large file without reading it', () => {
    const root = realTemp({ 'CLAUDE.md': '', 'full.md': '' });
    truncateSync(path.join(root, 'CLAUDE.md'), 8 * 1024 ** 3);
    truncateSync(path.join(root, 'full.md'), 4 * 1024 ** 2);
    const view = doctorView(root, realTemp());
    expect(view.size('CLAUDE.md')).toBe(8 * 1024 ** 3);
    expect([view.read('CLAUDE.md'), view.bytes('CLAUDE.md')]).toEqual([undefined, undefined]);
    expect(view.bytes('full.md')?.length).toBe(4 * 1024 ** 2);
  });

  it('gives the bytes but no text of a file that is not UTF-8, and keeps a byte-order mark', () => {
    const root = realTemp({ 'bom.md': '\uFEFFa\n' });
    execFileSync(process.execPath, [
      '-e',
      'fs.writeFileSync(process.argv[1], Buffer.from([255, 65]))',
      path.join(root, 'latin.md'),
    ]);
    const view = doctorView(root, realTemp());
    expect([...(view.bytes('latin.md') ?? [])]).toEqual([255, 65]);
    expect(view.read('latin.md')).toBeUndefined();
    expect(view.read('bom.md')).toBe('\uFEFFa\n');
  });
});

describe('doctorView above the project', () => {
  const MEMORY = { 'CLAUDE.md': 'top\n', '.claude/CLAUDE.md': 'inner\n', 'CLAUDE.local.md': 'own\n' };

  it('reads only the three memory files, up to the git root and no further', () => {
    const top = realTemp({ 'CLAUDE.md': 'beyond\n' });
    const repo = path.join(top, 'repo');
    writeFiles(repo, { ...MEMORY, 'AGENTS.md': 'x\n', '.git/HEAD': '', 'packages/app/a.md': '' });
    const above = doctorView(path.join(repo, 'packages/app'), realTemp()).above();
    expect(above.map(({ project, home }) => [project, home])).toEqual([
      ['app', false],
      ['packages/app', false],
    ]);
    const root = above[1];
    expect(Object.keys(MEMORY).map((file) => root?.read(file))).toEqual(Object.values(MEMORY));
    expect(root?.real('AGENTS.md')).toEqual({ kind: 'file', path: 'AGENTS.md' });
    for (const file of ['AGENTS.md', '.git/HEAD', 'packages/app/a.md', './AGENTS.md']) {
      expect([root?.read(file), root?.bytes(file), root?.size(file)]).toEqual([
        undefined,
        undefined,
        undefined,
      ]);
    }
  });

  it.each([
    ['at the home folder', '', [false, true]],
    ['above the home folder', '..', [false, true, false]],
  ])('lists but never reads the home folder and those above it, with the git root %s', (_name, up, homes) => {
    const top = realTemp();
    const home = path.join(top, 'user');
    writeFiles(top, MEMORY);
    writeFiles(home, { ...MEMORY, 'code/CLAUDE.md': 'code\n', 'code/app/CLAUDE.md': 'app\n' });
    mkdirSync(path.join(home, up, '.git'));
    const view = doctorView(path.join(home, 'code/app'), home);
    const [code, ...closed] = view.above();
    expect(view.above().map((folder) => folder.home)).toEqual(homes);
    expect([view.read('CLAUDE.md'), code?.read('CLAUDE.md')]).toEqual(['app\n', 'code\n']);
    for (const folder of closed) {
      for (const file of Object.keys(MEMORY)) {
        expect(folder.real(file)).toEqual({ kind: 'file', path: file });
        expect([folder.read(file), folder.bytes(file), folder.size(file)]).toEqual([
          undefined,
          undefined,
          undefined,
        ]);
      }
    }
  });

  it.skipIf(!linksWork)('never reads the user memory where ~/.claude is a link into the repository', () => {
    const home = realTemp({
      'dot/.claude/CLAUDE.md': 'mine\n',
      'dot/CLAUDE.md': 'repo\n',
      'dot/app/a.md': '',
    });
    mkdirSync(path.join(home, 'dot/.git'));
    symlinkSync('dot/.claude', path.join(home, '.claude'));
    const [dot] = doctorView(path.join(home, 'dot/app'), home).above();
    expect(dot?.read('CLAUDE.md')).toBe('repo\n');
    expect(dot?.read('.claude/CLAUDE.md')).toBeUndefined();
  });

  it.each([
    ['the home folder', 'user'],
    ['a folder above it', '.'],
    ['the Claude Code user folder', 'user/.claude'],
  ])('reads and walks nothing in a project that is %s', (_name, project) => {
    const top = realTemp({ 'CLAUDE.md': 'a\n', 'user/CLAUDE.md': 'b\n', 'user/.claude/CLAUDE.md': 'c\n' });
    const view = doctorView(path.join(top, project), path.join(top, 'user'));
    expect(view.real('CLAUDE.md').kind).toBe('file');
    expect(view.read('CLAUDE.md')).toBeUndefined();
    expect(view.walk()).toEqual({ files: [], capped: false, unread: [''] });
  });
});

describe('doctorView writes', () => {
  it.each(['doctor-view', 'doctor-lookup', 'doctor-walk'])('imports only read functions in %s.ts', (name) => {
    const source = readFileSync(path.resolve(import.meta.dirname, `../src/cli/${name}.ts`), 'utf8');
    const [, imported = ''] = /import \{([^}]*)\} from 'node:fs'/.exec(source) ?? [];
    const names = imported.split(',').map((one) => one.trim());
    expect(names.filter((one) => !['', 'readdirSync', 'type Stats', 'type Dirent'].includes(one))).toEqual(
      [],
    );
    expect(source).not.toMatch(/node:child_process|node:fs\/promises|import\(|require\(/);
  });

  it('leaves the project, its repository and the home folder as they were', () => {
    const home = realTemp({ 'CLAUDE.md': 'home\n' });
    const root = path.join(home, 'app');
    writeFiles(root, {
      'CLAUDE.md': '@docs/a.md\n',
      'docs/a.md': 'a\n',
      '.gitignore': 'tmp/\n',
      'tmp/x': '',
    });
    execFileSync('git', ['init', '-q', root]);
    const before = stateOf(home);
    const view = doctorView(root, home);
    view.above();
    for (const file of ['CLAUDE.md', 'docs/a.md', 'none.md']) {
      view.real(file);
      view.read(file);
      view.size(file);
    }
    expect(view.ignored(['tmp/x', 'docs/a.md'])).toEqual(new Set(['tmp/x']));
    expect(view.walk().files).toEqual(['.gitignore', 'CLAUDE.md', 'docs/a.md']);
    expect(stateOf(home)).toEqual(before);
  });
});
