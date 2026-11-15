import * as fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Applicable, plannedWrites } from '../src/cli/apply-changes.js';
import { applyPlan } from '../src/cli/apply.js';
import { compressed } from '../src/cli/blob-store.js';
import { ApplyError } from '../src/core/errors.js';
import { contentHash, exactHash } from '../src/core/hash.js';
import { emptyLock, serializeLock } from '../src/core/lock.js';
import { canSymlink, tempDir, writeFiles } from './helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof fs>();
  return { ...actual, renameSync: vi.fn(actual.renameSync) };
});

const realRename = vi.mocked(fs.renameSync).getMockImplementation() ?? fs.renameSync;
const STATE = TEST_BRAND.stateDir;
const LOCK = `${STATE}/lock.json`;
const LOCAL = `${STATE}/local`;
const POSIX = process.platform !== 'win32';
const BLOB = compressed('Kit rules.\n');
const KIT = { name: 'acmekit', version: '1.0.0' };

afterEach(() => {
  vi.mocked(fs.renameSync).mockImplementation(realRename);
});

function planOf(fields: Partial<Applicable>): Applicable {
  const lock = emptyLock(KIT);
  const empty = { ops: [], writes: new Map(), moves: [], blobs: new Map(), expected: new Map() };
  return { ...empty, lock, lockText: serializeLock(lock), ...fields };
}

// A legacy install's state, hook and memory files, the local ignore already as the kit writes it.
function legacyProject(): string {
  const dir = tempDir();
  writeFiles(dir, {
    '.oldkit/local/active-feature': 'login\n',
    '.claude/hooks/oldkit/guard.mjs': '// guard\n',
    '.claude/hooks/mine.mjs': '// mine\n',
    [`${LOCAL}/.gitignore`]: '*\n',
  });
  fs.mkdirSync(path.join(dir, '.oldkit/base'));
  fs.writeFileSync(path.join(dir, '.oldkit/base/abc'), BLOB);
  if (POSIX) fs.chmodSync(path.join(dir, '.oldkit/local/active-feature'), 0o600);
  return dir;
}

const MOVES = [
  { from: '.oldkit/local/active-feature', to: `${LOCAL}/active-feature` },
  { from: '.oldkit/base/abc', to: `${STATE}/base/abc` },
  { from: '.claude/hooks/oldkit/guard.mjs', to: '.claude/hooks/acmekit/guard.mjs' },
];

function read(dir: string, file: string): Buffer {
  return fs.readFileSync(path.join(dir, file));
}

/** Every file and folder outside the kit's local folder, with each file's bytes and mode. */
function contents(dir: string, relative = ''): Map<string, string> {
  const found = new Map<string, string>();
  for (const entry of fs.readdirSync(path.join(dir, relative), { withFileTypes: true })) {
    const child = relative === '' ? entry.name : `${relative}/${entry.name}`;
    if (child === `${LOCAL}/backup`) continue;
    if (entry.isDirectory()) {
      found.set(`${child}/`, '');
      for (const [file, bytes] of contents(dir, child)) found.set(file, bytes);
    } else {
      const mode = fs.statSync(path.join(dir, child)).mode & 0o777;
      found.set(child, `${read(dir, child).toString('base64')} ${String(POSIX ? mode : 0)}`);
    }
  }
  return found;
}

function failRenameAt(failing: number): void {
  let calls = 0;
  vi.mocked(fs.renameSync).mockImplementation((from, to) => {
    calls += 1;
    if (calls === failing) throw Object.assign(new Error('injected failure'), { code: 'EIO' });
    realRename(from, to);
  });
}

describe('an apply that moves files (ADR-0012)', () => {
  it('writes each source byte for byte, with its mode, at its target, then deletes the source', () => {
    const dir = legacyProject();
    const result = applyPlan(dir, planOf({ moves: MOVES }), TEST_BRAND);
    expect(result.changed).toBe(true);
    expect(read(dir, `${LOCAL}/active-feature`).toString()).toBe('login\n');
    expect(read(dir, `${STATE}/base/abc`).equals(BLOB)).toBe(true);
    expect(read(dir, '.claude/hooks/acmekit/guard.mjs').toString()).toBe('// guard\n');
    if (POSIX) expect(fs.statSync(path.join(dir, `${LOCAL}/active-feature`)).mode & 0o777).toBe(0o600);
    for (const { from } of MOVES) expect(fs.existsSync(path.join(dir, from))).toBe(false);
    const manifest = JSON.parse(read(dir, `${result.backup ?? ''}/manifest.json`).toString()) as {
      paths: Record<string, { type: string }>;
    };
    expect(manifest.paths['.oldkit/base/abc']?.type).toBe('file');
    expect(manifest.paths[`${STATE}/base/abc`]?.type).toBe('absent');
  });

  it('removes the folders the moves emptied, deepest first, and keeps one that holds a user file', () => {
    const dir = legacyProject();
    applyPlan(dir, planOf({ moves: MOVES }), TEST_BRAND);
    expect(fs.existsSync(path.join(dir, '.oldkit'))).toBe(false);
    expect(fs.existsSync(path.join(dir, '.claude/hooks/oldkit'))).toBe(false);
    expect(read(dir, '.claude/hooks/mine.mjs').toString()).toBe('// mine\n');
    expect(fs.readdirSync(path.join(dir, LOCAL, 'backup'))).toHaveLength(1);
  });

  it('puts every file back, with its mode, wherever the apply fails', () => {
    const dir = legacyProject();
    const before = contents(dir);
    let failing = 1;
    for (; ; failing += 1) {
      failRenameAt(failing);
      try {
        applyPlan(dir, planOf({ moves: MOVES }), TEST_BRAND);
        break;
      } catch (error) {
        expect(error, `failure at rename ${String(failing)}`).toBeInstanceOf(ApplyError);
        expect((error as ApplyError).message).toContain('every file it touched was restored');
        expect(contents(dir), `after a failure at rename ${String(failing)}`).toEqual(before);
      }
    }
    expect(failing).toBe(MOVES.length + 2);
  });

  it('refuses a move whose target is taken, or whose source changed or went, and writes nothing', () => {
    const dir = tempDir();
    writeFiles(dir, { 'old.md': 'kit\n', 'new.md': 'mine\n', 'other.md': 'edited\n' });
    const taken = planOf({ moves: [{ from: 'old.md', to: 'new.md' }] });
    expect(() => applyPlan(dir, taken, TEST_BRAND)).toThrow(
      'new.md: is where the kit moves old.md, but something is there now, so the kit wrote nothing',
    );
    const gone = planOf({ moves: [{ from: 'gone.md', to: 'moved.md' }] });
    expect(() => applyPlan(dir, gone, TEST_BRAND)).toThrow('gone.md: changed after the plan was made');
    const edited = planOf({
      moves: [{ from: 'other.md', to: 'moved.md' }],
      expected: new Map([['other.md', exactHash('kit\n')]]),
    });
    expect(() => applyPlan(dir, edited, TEST_BRAND)).toThrow('other.md: changed after the plan was made');
    expect(['old.md', 'new.md', 'other.md'].map((file) => read(dir, file).toString())).toEqual([
      'kit\n',
      'mine\n',
      'edited\n',
    ]);
    expect(fs.existsSync(path.join(dir, 'moved.md'))).toBe(false);
    expect(fs.existsSync(path.join(dir, LOCK))).toBe(false);
  });

  it('only deletes a source whose target the apply writes itself: a base blob, or the local ignore file', () => {
    const dir = tempDir();
    const content = 'Kit rules.\n';
    const hash = contentHash(content);
    writeFiles(dir, { '.oldkit/local/.gitignore': '*\n!keep\n' });
    fs.mkdirSync(path.join(dir, '.oldkit/base'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.oldkit/base', hash), Buffer.from('not the blob'));
    const lock = {
      ...emptyLock(KIT),
      files: new Map([['rules.md', { module: 'm', strategy: 'owned', base: hash }] as const]),
    };
    const plan = planOf({
      lock,
      lockText: serializeLock(lock),
      blobs: new Map([[hash, content]]),
      moves: [
        { from: `.oldkit/base/${hash}`, to: `${STATE}/base/${hash}` },
        { from: '.oldkit/local/.gitignore', to: `${LOCAL}/.gitignore` },
      ],
    });
    expect(plannedWrites(fs.realpathSync.native(dir), plan, TEST_BRAND)).toEqual([
      `${STATE}/base/${hash}`,
      `.oldkit/base/${hash}`,
      '.oldkit/local/.gitignore',
      LOCK,
    ]);
    applyPlan(dir, plan, TEST_BRAND);
    expect(read(dir, `${STATE}/base/${hash}`).equals(compressed(content))).toBe(true);
    expect(read(dir, `${LOCAL}/.gitignore`).toString()).toBe('*\n');
    expect(fs.existsSync(path.join(dir, '.oldkit'))).toBe(false);
  });
});

describe('an apply whose plan deletes the lock', () => {
  it('deletes the lock last, after every other change, and puts it back when a change fails', () => {
    const dir = tempDir();
    writeFiles(dir, {
      [LOCK]: '{}\n',
      'kit.md': 'kit\n',
      'mine.md': 'mine\n',
      [`${LOCAL}/.gitignore`]: '*\n',
    });
    const plan = planOf({ writes: new Map([['kit.md', null]]), lockText: null });
    expect(plannedWrites(fs.realpathSync.native(dir), plan, TEST_BRAND)).toEqual(['kit.md', LOCK]);
    failRenameAt(1);
    const failing = planOf({
      writes: new Map([
        ['kit.md', null],
        ['new.md', 'x\n'],
      ]),
      lockText: null,
    });
    expect(() => applyPlan(dir, failing, TEST_BRAND)).toThrow('every file it touched was restored');
    expect(read(dir, LOCK).toString()).toBe('{}\n');
    vi.mocked(fs.renameSync).mockImplementation(realRename);
    applyPlan(dir, plan, TEST_BRAND);
    expect(['kit.md', LOCK].map((file) => fs.existsSync(path.join(dir, file)))).toEqual([false, false]);
    expect(read(dir, 'mine.md').toString()).toBe('mine\n');
  });

  it('changes nothing when there is no lock to delete and nothing else to do', () => {
    const dir = tempDir();
    expect(plannedWrites(fs.realpathSync.native(dir), planOf({ lockText: null }), TEST_BRAND)).toEqual([]);
    expect(applyPlan(dir, planOf({ lockText: null }), TEST_BRAND)).toEqual({ changed: false, warnings: [] });
  });
});

describe('the folders an apply removes once the lock is written', () => {
  it('removes each folder its deletes emptied, deepest first, and never one that holds anything', () => {
    const dir = tempDir();
    writeFiles(dir, {
      'a/b/c/kit.md': 'kit\n',
      'a/mine.md': 'mine\n',
      'only/kit.md': 'kit\n',
      'top.md': 'kit\n',
    });
    fs.mkdirSync(path.join(dir, 'empty'));
    const writes = new Map<string, null>([
      ['a/b/c/kit.md', null],
      ['only/kit.md', null],
      ['top.md', null],
    ]);
    expect(applyPlan(dir, planOf({ writes }), TEST_BRAND).warnings).toEqual([]);
    expect(fs.readdirSync(dir).sort()).toEqual([STATE, 'a', 'empty']);
    expect(fs.readdirSync(path.join(dir, 'a'))).toEqual(['mine.md']);
    expect(fs.readdirSync(path.join(dir, LOCAL, 'backup'))).toHaveLength(1);
  });

  it.runIf(canSymlink())('never removes a folder through a symlink', () => {
    const dir = tempDir();
    writeFiles(dir, { 'real/kit.md': 'kit\n' });
    fs.symlinkSync(path.join(dir, 'real'), path.join(dir, 'link'), 'dir');
    applyPlan(dir, planOf({ writes: new Map([['link/kit.md', null]]) }), TEST_BRAND);
    expect(fs.lstatSync(path.join(dir, 'link')).isSymbolicLink()).toBe(true);
    expect(fs.readdirSync(path.join(dir, 'real'))).toEqual([]);
  });
});
