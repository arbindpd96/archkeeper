import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  truncateSync,
} from 'node:fs';
import path from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { doctorView } from '../src/cli/doctor-view.js';
import { canSymlink, foldsCase, realTemp, writeFiles } from './helpers.js';
import { processorTime, timeLimit } from './time-limit.js';

const linksWork = canSymlink();
const POSIX = process.platform !== 'win32';
const PERMISSIONS = POSIX && process.getuid?.() !== 0;

function lock(absolute: string): void {
  const { mode } = lstatSync(absolute);
  chmodSync(absolute, 0);
  onTestFinished(() => {
    chmodSync(absolute, mode);
  });
}

// Every path below a folder with its kind, times, mode and content, to show that nothing was written.
function stateOf(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .map((entry) => {
      const file = path.join(entry.parentPath, entry.name);
      const content = entry.isFile() ? readFileSync(file, 'base64') : '';
      const stats = lstatSync(file);
      return [file, stats.mode, stats.mtimeMs, stats.ctimeMs, stats.size, content].join(' ');
    })
    .sort();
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

describe('doctorView paths no system can look up', () => {
  it('says a path with a NUL or of over 4,096 characters is missing, however many segments it has', () => {
    const view = doctorView(realTemp({ 'a.md': 'a\n' }), realTemp());
    for (const file of [
      'a\0b',
      'a.md\0',
      'x/'.repeat(240_000),
      'x'.repeat(2_000_000),
      `${'./'.repeat(2_048)}a.md`,
    ]) {
      expect(view.real(file)).toEqual({ kind: 'missing' });
      expect(view.read(file)).toBeUndefined();
      expect(view.listing(file)).toEqual({ kind: 'absent' });
      expect(view.ignored([file]).unanswered).toEqual(new Set([file]));
    }
    expect(view.read(`${'./'.repeat(2_046)}a.md`)).toBe('a\n');
  });

  it.skipIf(!linksWork)('looks up a long path through a link to its own folder in little time', () => {
    const root = realTemp({ 'a.md': 'a\n' });
    symlinkSync('.', path.join(root, 'dot'));
    const view = doctorView(root, realTemp());
    expect(view.read(`${'dot/'.repeat(1_000)}a.md`)).toBe('a\n');
    const start = processorTime();
    expect(view.real(`${'dot/'.repeat(100_000)}a.md`)).toEqual({ kind: 'missing' });
    expect(processorTime() - start).toBeLessThan(timeLimit(100));
  });

  it.skipIf(!POSIX || !linksWork)('takes a backslash for a letter where the system does', () => {
    const root = realTemp({ 'link\\a.md': 'odd\n', 'real/a.md': 'a\n', '.gitignore': 'link\\\\a.md\n' });
    symlinkSync('real', path.join(root, 'link'));
    execFileSync('git', ['init', '-q', root]);
    const view = doctorView(root, realTemp());
    expect(view.real('link\\a.md')).toEqual({ kind: 'file', path: 'link\\a.md' });
    expect(view.read('link\\a.md')).toBe('odd\n');
    expect(view.ignored(['link\\a.md', 'link/a.md'])).toEqual({
      ignored: new Set(['link\\a.md']),
      inSubmodule: new Set(),
      unanswered: new Set(),
    });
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
    const root = realTemp({ 'CLAUDE.md': '', 'full.md': '', 'over.md': '' });
    truncateSync(path.join(root, 'CLAUDE.md'), 8 * 1024 ** 3);
    truncateSync(path.join(root, 'full.md'), 4 * 1024 ** 2);
    truncateSync(path.join(root, 'over.md'), 4 * 1024 ** 2 + 1);
    const view = doctorView(root, realTemp());
    expect(view.size('CLAUDE.md')).toBe(8 * 1024 ** 3);
    expect([view.read('CLAUDE.md'), view.bytes('CLAUDE.md')]).toEqual([undefined, undefined]);
    expect(view.bytes('full.md')?.length).toBe(4 * 1024 ** 2);
    expect([view.bytes('over.md'), view.size('over.md')]).toEqual([undefined, 4 * 1024 ** 2 + 1]);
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

describe('doctorView writes', () => {
  it.each(['doctor-view', 'doctor-lookup', 'doctor-walk'])('imports only read functions in %s.ts', (name) => {
    const source = readFileSync(path.resolve(import.meta.dirname, `../src/cli/${name}.ts`), 'utf8');
    const [, imported = ''] = /import \{([^}]*)\} from 'node:fs'/.exec(source) ?? [];
    const names = imported.split(',').map((one) => one.trim());
    const types = ['type Stats', 'type BigIntStats', 'type Dirent'];
    const allowed = ['', 'readdirSync', 'statSync', 'lstatSync', ...types];
    expect(names.filter((one) => !allowed.includes(one))).toEqual([]);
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
    expect(view.ignored(['tmp/x', 'docs/a.md']).ignored).toEqual(new Set(['tmp/x']));
    expect(view.walk().files).toEqual(['.gitignore', 'CLAUDE.md', 'docs/a.md']);
    expect(stateOf(home)).toEqual(before);
  });
});
