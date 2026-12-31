import * as fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Applicable } from '../src/cli/apply-changes.js';
import { applyPlan, applyWrites } from '../src/cli/apply.js';
import { ApplyError } from '../src/core/errors.js';
import { exactHash } from '../src/core/hash.js';
import { emptyLock, serializeLock } from '../src/core/lock.js';
import { canSymlink, realTemp } from './helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof fs>();
  return { ...actual, renameSync: vi.fn(actual.renameSync) };
});

const realRename = vi.mocked(fs.renameSync).getMockImplementation() ?? fs.renameSync;
const FILES = { 'a.md': 'old a\n', 'b.md': 'old b\n' };
const NEXT = new Map([
  ['a.md', 'new a\n'],
  ['b.md', 'new b\n'],
]);
const TYPED = 'typed by a person\n';

afterEach(() => {
  vi.mocked(fs.renameSync).mockImplementation(realRename);
});

function read(dir: string, file: string): string {
  return fs.readFileSync(path.join(dir, file), 'utf8');
}

function hashes(files: Readonly<Record<string, string>>): Map<string, string> {
  return new Map(Object.entries(files).map(([file, text]) => [file, exactHash(text)]));
}

function planOf(fields: Partial<Applicable>): Applicable {
  const lock = emptyLock({ name: 'acmekit', version: '1.0.0' });
  const empty = { ops: [], writes: new Map(), moves: [], blobs: new Map(), expected: new Map() };
  return { ...empty, lock, lockText: serializeLock(lock), ...fields };
}

function messageOf(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    if (error instanceof ApplyError) return error.message;
    throw error;
  }
  throw new Error('the apply succeeded');
}

/** Runs `then` right after the apply has put `file` in place. */
function afterWriteOf(file: string, then: () => void): void {
  vi.mocked(fs.renameSync).mockImplementation((from, to) => {
    realRename(from, to);
    if (path.basename(String(to)) === file) then();
  });
}

/** Makes every write of `file` fail, a restore included, after running `first`. */
function failWritesOf(file: string, first: () => void = () => undefined): void {
  vi.mocked(fs.renameSync).mockImplementation((from, to) => {
    if (path.basename(String(to)) !== file) {
      realRename(from, to);
      return;
    }
    first();
    throw Object.assign(new Error('injected failure'), { code: 'EIO' });
  });
}

describe.each([
  ['applyWrites', (dir: string) => applyWrites(dir, NEXT, hashes(FILES), TEST_BRAND)],
  [
    'applyPlan',
    (dir: string) => applyPlan(dir, planOf({ writes: NEXT, expected: hashes(FILES) }), TEST_BRAND),
  ],
])('%s, while a person saves files', (_name, apply) => {
  it('stops at a file saved since the backup, keeps it and puts back what it wrote', () => {
    const dir = realTemp(FILES);
    afterWriteOf('a.md', () => {
      fs.writeFileSync(path.join(dir, 'b.md'), TYPED);
    });
    const message = messageOf(() => apply(dir));
    expect(message).toContain('b.md: could not be changed (it changed while the run was writing');
    expect(message).toContain('every file it touched was restored');
    expect([read(dir, 'a.md'), read(dir, 'b.md')]).toEqual(['old a\n', TYPED]);
  });

  it('leaves a file saved after the run wrote it out of the rollback, and names it', () => {
    const dir = realTemp(FILES);
    failWritesOf('b.md', () => {
      fs.writeFileSync(path.join(dir, 'a.md'), TYPED);
    });
    const message = messageOf(() => apply(dir));
    expect(message).toContain('these could not be restored: a.md (it changed after the run wrote it');
    expect([read(dir, 'a.md'), read(dir, 'b.md')]).toEqual([TYPED, 'old b\n']);
  });

  it('does not call a file unrestored that its failed write never touched', () => {
    const dir = realTemp(FILES);
    failWritesOf('b.md');
    expect(messageOf(() => apply(dir))).toContain('every file it touched was restored');
    expect([read(dir, 'a.md'), read(dir, 'b.md')]).toEqual(['old a\n', 'old b\n']);
  });
});

describe('applyPlan, on paths it creates and deletes', () => {
  it('stops at a new path where a file appeared meanwhile, and keeps that file', () => {
    const dir = realTemp(FILES);
    afterWriteOf('a.md', () => {
      fs.writeFileSync(path.join(dir, 'new.md'), TYPED);
    });
    const writes = new Map([
      ['a.md', 'new a\n'],
      ['new.md', 'kit\n'],
    ]);
    const message = messageOf(() => applyPlan(dir, planOf({ writes }), TEST_BRAND));
    expect(message).toContain('new.md: could not be changed (it changed while the run was writing');
    expect([read(dir, 'a.md'), read(dir, 'new.md')]).toEqual(['old a\n', TYPED]);
  });

  it('keeps a file that a person wrote again after the run deleted it', () => {
    const dir = realTemp(FILES);
    failWritesOf('b.md', () => {
      fs.writeFileSync(path.join(dir, 'a.md'), TYPED);
    });
    const writes = new Map([
      ['a.md', null],
      ['b.md', 'new b\n'],
    ]);
    const message = messageOf(() => applyPlan(dir, planOf({ writes }), TEST_BRAND));
    expect(message).toContain('these could not be restored: a.md');
    expect(read(dir, 'a.md')).toBe(TYPED);
  });

  it.runIf(canSymlink())('writes one text at two paths that a linked folder makes the same file', () => {
    const dir = realTemp({ 'real/a.md': 'old\n' });
    fs.symlinkSync(path.join(dir, 'real'), path.join(dir, 'link'), 'dir');
    const writes = new Map([
      ['real/a.md', 'new\n'],
      ['link/a.md', 'new\n'],
    ]);
    expect(applyPlan(dir, planOf({ writes }), TEST_BRAND).changed).toBe(true);
    expect(read(dir, 'real/a.md')).toBe('new\n');
  });
});
