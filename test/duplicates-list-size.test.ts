import type * as Fs from 'node:fs';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectIndex } from '../src/hooks/runtime/duplicates/index-store.js';
import { LIST_PATH, listText, updateList } from '../src/hooks/runtime/duplicates/list.js';
import { tempDir, writeFiles } from './helpers.js';

const room = vi.hoisted(() => ({ sizes: [] as number[] }));

vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof Fs>();
  const readSync = (...args: Parameters<typeof fs.readSync>): number => {
    room.sizes.push(args[1].byteLength);
    return fs.readSync(...args);
  };
  return { ...fs, readSync };
});

const INDEX = {
  declared: [['src/größe.ts', [{ name: 'größe', line: 1, text: 'function größe()', member: false }]]],
  unread: 0,
  isListed: true,
} as unknown as ProjectIndex;

beforeEach(() => {
  room.sizes = [];
});

describe('the stored lookup list', () => {
  it.each([
    ['a new list', INDEX, listText(INDEX)],
    ['no index', undefined, ''],
  ])('is replaced unread where it is longer than what is written for %s', (_name, index, text) => {
    const dir = tempDir();
    writeFiles(dir, { [LIST_PATH]: 'x'.repeat(5_000_000) });
    expect(updateList(dir, index)).toEqual({ written: true });
    expect(readFileSync(path.join(dir, LIST_PATH), 'utf8')).toBe(text);
    expect(Math.max(0, ...room.sizes)).toBeLessThan(1_000);
  });

  it('is read in full, and left as it is, where it is the same', () => {
    const dir = tempDir();
    updateList(dir, INDEX);
    expect(updateList(dir, INDEX)).toBeUndefined();
    writeFiles(dir, { [LIST_PATH]: '' });
    expect(updateList(dir, undefined)).toBeUndefined();
  });
});
