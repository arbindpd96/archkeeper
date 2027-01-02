import type * as fs from 'node:fs';
import { realpathSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { readFileBytes } from '../src/cli/project-files.js';
import { mapView } from '../src/cli/project-view.js';
import { NO_FOLLOW, readRegularFile } from '../src/system/project.js';
import { canSymlink, tempDir, writeFiles } from './helpers.js';

// Windows has no flag that leaves a link alone, and every system is tested here as if it had none.
vi.mock('node:fs', async (original) => {
  const actual = await original<typeof fs>();
  return { ...actual, constants: { ...actual.constants, O_NOFOLLOW: undefined } };
});

describe.skipIf(!canSymlink())('a linked file, where the system has no flag against links', () => {
  function linked(target: string, link: string): string {
    const dir = realpathSync.native(tempDir());
    writeFiles(dir, { [target]: '{"description":"Elsewhere"}', [`${path.dirname(link)}/beside.txt`]: '' });
    symlinkSync(path.join(dir, target), path.join(dir, link));
    return dir;
  }

  it('is not read by a hook or a command, and the file itself is', () => {
    expect(NO_FOLLOW).toBe(0);
    const dir = linked('real.json', 'app/link.json');
    const [real, link] = [path.join(dir, 'real.json'), path.join(dir, 'app/link.json')];
    expect(readRegularFile(real, 100)).toContain('Elsewhere');
    expect(readFileBytes(real)?.toString()).toContain('Elsewhere');
    for (const read of [() => readRegularFile(link, 100), () => readFileBytes(link)]) {
      expect(read).toThrow(expect.objectContaining({ code: 'ELOOP' }) as Error);
    }
  });

  it('counts as absent for the map', () => {
    const view = mapView(linked('real.json', 'app/package.json'));
    expect(view.read('real.json')).toContain('Elsewhere');
    expect(view.read('app/package.json')).toBeUndefined();
  });
});
