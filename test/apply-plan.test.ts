import * as fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Applicable, plannedWrites } from '../src/cli/apply-changes.js';
import { applyPlan } from '../src/cli/apply.js';
import { ApplyError } from '../src/core/errors.js';
import { contentHash } from '../src/core/hash.js';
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
const KIT = { name: 'acmekit', version: '1.0.0' };

afterEach(() => {
  vi.mocked(fs.renameSync).mockImplementation(realRename);
});

function planOf(fields: Partial<Applicable>): Applicable {
  const lock = emptyLock(KIT);
  const empty = { ops: [], writes: new Map(), blobs: new Map(), expected: new Map() };
  return { ...empty, lock, lockText: serializeLock(lock), ...fields };
}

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

describe('an apply that changes, deletes and creates files', () => {
  it('puts every file back, with its mode, wherever the apply fails', () => {
    const dir = tempDir();
    writeFiles(dir, { 'kit.md': 'old\n', 'gone/kit.md': 'kit\n', [`${LOCAL}/.gitignore`]: '*\n' });
    if (POSIX) for (const file of ['kit.md', 'gone/kit.md']) fs.chmodSync(path.join(dir, file), 0o600);
    const base = contentHash('new\n');
    const files = new Map([['kit.md', { module: 'm', strategy: 'owned', base }] as const]);
    const lock = { ...emptyLock(KIT), files };
    const writes = new Map([
      ['kit.md', 'new\n'],
      ['gone/kit.md', null],
      ['new/kit.md', 'new\n'],
    ]);
    const plan = planOf({ lock, lockText: serializeLock(lock), blobs: new Map([[base, 'new\n']]), writes });
    const order = [`${STATE}/base/${base}`, ...writes.keys(), LOCK];
    expect(plannedWrites(fs.realpathSync.native(dir), plan, TEST_BRAND)).toEqual(order);
    const before = contents(dir);
    let failing = 1;
    for (; ; failing += 1) {
      failRenameAt(failing);
      try {
        applyPlan(dir, plan, TEST_BRAND);
        break;
      } catch (error) {
        expect(error, `failure at rename ${String(failing)}`).toBeInstanceOf(ApplyError);
        expect((error as ApplyError).message).toContain('every file it touched was restored');
        expect(contents(dir), `after a failure at rename ${String(failing)}`).toEqual(before);
      }
    }
    // Every change but the delete renames one file into place.
    expect(failing).toBe(order.length);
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
