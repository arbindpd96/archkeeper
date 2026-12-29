import * as fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { doctorView } from '../src/cli/doctor-view.js';
import { canSymlink, tempDir, writeFiles } from './helpers.js';

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof fs>();
  return { ...actual, openSync: vi.fn(actual.openSync) };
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
