import { symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { activeFeature } from '../src/hooks/runtime/memory/active-feature.js';
import { canSymlink, tempDir, writeFiles } from './helpers.js';
import { memoryText } from './hook-helpers.js';
import { processorTime, timeLimit } from './time-limit.js';

const POINTER = `${BRAND.stateDir}/local/active-feature`;
const IGNORE_ALL = `${BRAND.stateDir}/local/.gitignore`;
const memoryOf = (name: string): string => `docs/features/${name}/MEMORY.md`;

const DOTTED = ['v0.1-m7-lifecycle', 'v0.1', '1.2.3', 'a.b-c.d', 'login-v2.0', 'console.log', 'a-con.x'];
// A bare `con` worked before dots did, though Windows cannot make a folder of that name.
const PLAIN = ['login', 'v0-1-m9', '2fa', 'x', ...(process.platform === 'win32' ? [] : ['con'])];
// Names a folder can have on every OS; git and Windows treat some of them as special.
const REFUSED_FOLDERS = [
  '.hidden',
  '.git',
  'v0..1',
  'v0.-1',
  'v0-.1',
  'v0--1',
  '-login',
  'login-',
  'Login',
  'V0.1',
  'v0.1 login',
  'v0.1_login',
  '_template',
  'café.1',
];
// Names Windows cannot make as plain folders, and device names, which it opens as the device.
const REFUSED_POSIX_FOLDERS = [
  'v0.1.',
  'v0.1\\x',
  'v0.1\nx',
  'v0.1\u001b[31m',
  'con.x',
  'nul.1',
  'com1.x',
  'lpt9.a-b',
];
const REFUSED_POINTERS = [
  '.',
  '..',
  '../login',
  'v0.1/../login',
  '/login',
  'v0.1/',
  'C:login',
  'v0.1\u0000x',
  'a\nb',
];

/** The feature the hooks take, as the way they found it and its name, or the names they would ask about. */
function found(projectDir: string): string | readonly string[] {
  const active = activeFeature(projectDir);
  return 'memory' in active ? `${active.memory.foundBy} ${active.memory.name}` : active.inProgress;
}

// Two features are in progress, so the hooks ask when they refuse the pointer. With one they would take that one.
// They read a pointer only from a `local/` folder whose .gitignore ignores everything, as session-start leaves it.
function pointingAt(pointer: string, files: Readonly<Record<string, string>> = {}): string {
  const dir = tempDir();
  const others = { [memoryOf('login')]: memoryText(), [memoryOf('other')]: memoryText() };
  writeFiles(dir, { ...others, ...files, [IGNORE_ALL]: '*\n', [POINTER]: `${pointer}\n` });
  return dir;
}

describe('the feature names the memory hooks take (#45)', () => {
  it.each([...DOTTED, ...PLAIN])('takes %s from the pointer and from the scan', (name) => {
    expect(found(pointingAt(name, { [memoryOf(name)]: memoryText() }))).toBe(`pointer ${name}`);
    const dir = tempDir();
    writeFiles(dir, { [memoryOf(name)]: memoryText() });
    expect(found(dir)).toBe(`scan ${name}`);
  });

  it('asks which when a dotted and a plain feature are both in progress', () => {
    const dir = tempDir();
    writeFiles(dir, { [memoryOf('v0.1-login')]: memoryText(), [memoryOf('login')]: memoryText() });
    expect(found(dir)).toEqual(['login', 'v0.1-login']);
  });

  function refusesFolder(name: string): void {
    expect(found(pointingAt(name, { [memoryOf(name)]: memoryText() }))).toEqual(['login', 'other']);
    const dir = tempDir();
    writeFiles(dir, { [memoryOf(name)]: memoryText() });
    expect(found(dir)).toEqual([]);
  }

  it.each(REFUSED_FOLDERS)('refuses %j in both, though its MEMORY.md is in progress', refusesFolder);

  it.skipIf(process.platform === 'win32').each(REFUSED_POSIX_FOLDERS)(
    'refuses %j in both, where a folder can have that name',
    refusesFolder,
  );

  it.each([...REFUSED_POINTERS, ...REFUSED_POSIX_FOLDERS])('never follows the pointer %j', (pointer) => {
    const outside = { 'docs/MEMORY.md': memoryText(), 'docs/features/MEMORY.md': memoryText() };
    expect(found(pointingAt(pointer, outside))).toEqual(['login', 'other']);
  });

  it('refuses a long hostile pointer at once', () => {
    for (const part of ['a', 'a.', 'a-', 'a.a-', 'con.']) {
      const dir = pointingAt(`${part.repeat(20_000)}!`);
      const start = processorTime();
      expect(found(dir)).toEqual(['login', 'other']);
      expect(processorTime() - start).toBeLessThan(timeLimit(1_000));
    }
  });

  it.each(['docs', 'docs/features', 'docs/features/login'])(
    'finds no feature, and does not throw, when %s is a file',
    (file) => {
      const dir = tempDir();
      writeFiles(dir, { [file]: 'A file.\n', [IGNORE_ALL]: '*\n', [POINTER]: 'login\n' });
      expect(found(dir)).toEqual([]);
    },
  );
});

describe.skipIf(!canSymlink())('the pointer and symlinks inside the project (ADR-0015)', () => {
  it('refuses a feature folder that is a symlink, as the scan does', () => {
    const dir = pointingAt('linked', { 'notes/linked/MEMORY.md': memoryText() });
    symlinkSync(path.join(dir, 'notes/linked'), path.join(dir, 'docs/features/linked'), 'dir');
    expect(found(dir)).toEqual(['login', 'other']);
  });

  it('refuses a docs/features that is a symlink, as the scan does', () => {
    const dir = tempDir();
    writeFiles(dir, { 'notes/login/MEMORY.md': memoryText(), 'docs/README.md': 'Docs.\n' });
    writeFiles(dir, { [IGNORE_ALL]: '*\n', [POINTER]: 'login\n' });
    symlinkSync(path.join(dir, 'notes'), path.join(dir, 'docs/features'), 'dir');
    expect(found(dir)).toEqual([]);
  });
});
