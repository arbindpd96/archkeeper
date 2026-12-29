import * as fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { doctorView } from '../src/cli/doctor-view.js';
import { canSymlink, tempDir, writeFiles } from './helpers.js';

// Gives the files neighbouring numbers of 64 bits, as Windows does, which are one number once they are rounded.
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof fs>();
  const met: bigint[] = [];
  const numbered = <T extends fs.Stats | fs.BigIntStats | undefined>(
    stats: T,
    own: bigint | undefined,
  ): T => {
    if (stats === undefined || own === undefined) return stats;
    if (!met.includes(own)) met.push(own);
    const wide = (1n << 60n) + BigInt(met.indexOf(own));
    return Object.assign(stats, { ino: typeof stats.ino === 'bigint' ? wide : Number(wide) });
  };
  const lstatSync = (file: string, options?: fs.StatSyncOptions): fs.Stats | fs.BigIntStats | undefined =>
    numbered(
      actual.lstatSync(file, options),
      actual.lstatSync(file, { bigint: true, throwIfNoEntry: false })?.ino,
    );
  const fstatSync = (file: number, options?: fs.StatOptions): fs.Stats | fs.BigIntStats =>
    numbered(actual.fstatSync(file, options), actual.fstatSync(file, { bigint: true }).ino);
  return { ...actual, lstatSync, fstatSync, openSync: vi.fn(actual.openSync) };
});

const realOpen = vi.mocked(fs.openSync).getMockImplementation() ?? fs.openSync;

afterEach(() => {
  vi.mocked(fs.openSync).mockImplementation(realOpen);
});

describe('doctorView while the project changes', () => {
  it.skipIf(!canSymlink()).each([
    ['stays swapped', false],
    ['is put back once the file is open', true],
  ])('gives no text through a folder swapped for a link after the lookup, which %s', (_name, putBack) => {
    const outside = tempDir();
    const root = fs.realpathSync.native(tempDir());
    writeFiles(outside, { 'a.md': 'secret\n' });
    writeFiles(root, { 'docs/a.md': 'a\n' });
    const [docs, aside] = [path.join(root, 'docs'), path.join(root, 'aside')];
    vi.mocked(fs.openSync).mockImplementation((...args) => {
      fs.renameSync(docs, aside);
      fs.symlinkSync(outside, docs);
      const descriptor = realOpen(...args);
      if (putBack) {
        fs.unlinkSync(docs);
        fs.renameSync(aside, docs);
      }
      return descriptor;
    });
    expect(doctorView(root, tempDir()).read('docs/a.md')).toBeUndefined();
    expect(fs.openSync).toHaveBeenCalled();
  });
});
