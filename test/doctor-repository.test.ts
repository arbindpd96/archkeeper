import { chmodSync, existsSync, mkdirSync, realpathSync, renameSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { outerRepository } from '../src/cli/doctor-repository.js';
import { doctorView } from '../src/cli/doctor-view.js';
import { installed, onlyFinding } from './doctor-install-helpers.js';
import { git, realTemp, stubEnv, tempDir, tempRepo, writeFiles } from './helpers.js';

const POSIX = process.platform !== 'win32';

/** Puts a git that only leaves a mark first on PATH, in a folder; tells whether it ran. */
function plantGit(folder: string): () => boolean {
  const mark = path.join(tempDir(), 'ran');
  writeFiles(folder, { git: `#!/bin/sh\ntouch '${mark}'\nexit 1\n` });
  chmodSync(path.join(folder, 'git'), 0o755);
  stubEnv('PATH', [folder, process.env.PATH ?? ''].join(path.delimiter));
  return () => existsSync(mark);
}

describe.runIf(POSIX)('a git that a repository around the project’s own ships (#42)', () => {
  it('is never started, and what it would say counts as unanswered', async () => {
    const outer = realTemp();
    git(outer, 'init', '-q');
    const inner = path.join(outer, 'inner');
    renameSync(await installed(), inner);
    const ran = plantGit(path.join(outer, 'tools'));
    expect(doctorView(inner, tempDir()).ignored(['a.md']).unanswered).toEqual(new Set(['a.md']));
    expect(onlyFinding(inner, 'INS-14').severity).toBe('info');
    expect(ran()).toBe(false);
  });

  it('is the user’s own where that repository holds the home folder', () => {
    const home = realTemp();
    const inner = path.join(home, 'code/app');
    for (const folder of [home, inner]) mkdirSync(path.join(folder, '.git'), { recursive: true });
    expect(outerRepository(inner)).toBe(home);
    stubEnv('HOME', home);
    expect(outerRepository(inner)).toBe(inner);
    expect(outerRepository(path.join(home, 'notes'))).toBe(home);
  });
});

describe('the time git may take (#42)', () => {
  it('is its own, all calls together', () => {
    const view = doctorView(realpathSync.native(tempRepo({ '.gitignore': '*.log\n' })), tempDir());
    let time = 0;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => (time += 100));
    expect(view.ignored(['a.log']).ignored).toEqual(new Set(['a.log']));
    time += 60_000;
    expect(view.ignored(['a.log']).ignored).toEqual(new Set(['a.log']));
    const answers = Array.from({ length: 20 }, () => view.ignored(['a.log']).unanswered.size);
    clock.mockRestore();
    expect(answers.at(-1)).toBe(1);
  });
});
