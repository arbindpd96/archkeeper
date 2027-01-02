import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { catchUp, checkEdit, duplicates } from '../src/hooks/runtime/duplicates/duplicates.js';
import { LIST_PATH } from '../src/hooks/runtime/duplicates/list.js';
import { sourceFilesOf } from '../src/hooks/runtime/duplicates/source-files.js';
import { tempDir, withEnv, writeFiles } from './helpers.js';
import { HOME } from './hook-helpers.js';

const NO_HURRY = 60_000;
const FULL = 3000;
const KNOWN = 'KNOWN known/a.ts:1 export const KNOWN';

const git = (dir: string, args: string[], input?: string): void => {
  expect(spawnSync('git', args, { cwd: dir, env: withEnv({}), input }).status).toBe(0);
};

/** A git project whose one file the list knows. */
function knownProject(): string {
  const dir = tempDir();
  writeFiles(dir, { 'known/a.ts': 'export const KNOWN = 1;\n' });
  git(dir, ['init', '-q']);
  start(dir);
  expect(linesOf(dir)).toEqual(['# name file:line first-line (1 declaration)', KNOWN]);
  return dir;
}

const start = (dir: string): unknown => catchUp({ projectDir: dir, home: HOME }, NO_HURRY);
const edit = (dir: string, file: string): unknown =>
  checkEdit(
    { payload: { cwd: dir, tool_input: { file_path: file } } },
    { projectDir: dir, home: HOME },
    NO_HURRY,
  );
const linesOf = (dir: string): string[] =>
  readFileSync(path.join(dir, LIST_PATH), 'utf8').trimEnd().split('\n');

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('the lookup list of a large project or on a slow computer', () => {
  it('keeps what it knows when an edit in another folder brings more files than it takes in', () => {
    const dir = knownProject();
    writeFiles(dir, { 'other/b.ts': 'export const OTHER = 1;\n' });
    // Entries of git's index alone, since writing so many files is slow.
    const entry = (index: number): string => `100644 ${'1'.repeat(40)} 0\tother/m${String(index)}.ts\n`;
    git(dir, ['update-index', '--index-info'], Array.from({ length: FULL }, (_, at) => entry(at)).join(''));
    for (const run of [() => edit(dir, 'other/b.ts'), () => start(dir)]) {
      run();
      expect(linesOf(dir).slice(1)).toEqual([KNOWN, 'OTHER other/b.ts:1 export const OTHER']);
    }
  });

  it('pushes nothing out for a file that is edited once it is full', () => {
    const dir = knownProject();
    const files = Array.from({ length: FULL }, (_, at) => `m/${String(at)}.ts`);
    writeFiles(dir, Object.fromEntries(files.map((file) => [file, 'export const ONE = 1;\n'])));
    start(dir);
    expect(linesOf(dir)[0]).toContain(`(${String(FULL)} declarations, 1 file not read yet)`);
    writeFiles(dir, { 'new/b.ts': 'export const NEW = 1;\n' });
    edit(dir, 'new/b.ts');
    expect(linesOf(dir)[0]).toContain(`(${String(FULL + 1)} declarations, 1 file not read yet)`);
    expect(linesOf(dir)).toContain(KNOWN);
  });

  it('takes the files that git tracks first, so a copied library does not fill the list', () => {
    const dir = tempDir();
    writeFiles(dir, { 'a-library/new.ts': '', 'src/own.ts': '' });
    git(dir, ['init', '-q']);
    git(dir, ['add', 'src']);
    expect(sourceFilesOf(dir, '')).toEqual(['src/own.ts', 'a-library/new.ts']);
  });

  it('leaves the search for new files to the next start once the project is large', () => {
    const dir = knownProject();
    const entry = (index: number): string => `100644 ${'1'.repeat(40)} 0\tm/${String(index)}.ts\n`;
    git(
      dir,
      ['update-index', '--index-info'],
      Array.from({ length: FULL + 1 }, (_, at) => entry(at)).join(''),
    );
    writeFiles(dir, {
      '.gitignore': 'private.ts\n',
      'private.ts': 'export const PRIVATE = 1;\n',
      'made.ts': 'export const MADE = 1;\n',
      'new [1].ts': 'export const NEW = 1;\n',
    });
    for (const file of ['new [1].ts', 'private.ts', 'known/a.ts']) edit(dir, file);
    const names = [KNOWN, 'NEW "new [1].ts":1 export const NEW'];
    expect(linesOf(dir)).toEqual([expect.stringContaining('3 files not read yet'), ...names]);
    start(dir);
    expect(linesOf(dir)).toEqual([expect.stringContaining('4 files not read yet'), ...names]);
  });

  it.skipIf(process.platform === 'win32').each([
    ['a session start', start],
    ['an edit', (dir: string) => edit(dir, 'known/a.ts')],
  ])('keeps what it knows, and says that new files are missing, where git is slow at %s', (_name, run) => {
    const dir = knownProject();
    const right = linesOf(dir);
    writeFileSync(path.join(dir, LIST_PATH), 'deploy known/a.ts:1 words of the project\n');
    const bin = tempDir();
    writeFileSync(path.join(bin, 'git'), '#!/bin/sh\nexec sleep 5\n', { mode: 0o755 });
    vi.stubEnv('PATH', `${bin}${path.delimiter}${process.env.PATH ?? ''}`);
    run(dir);
    vi.unstubAllEnvs();
    expect(linesOf(dir)).toEqual([
      '# name file:line first-line (1 declaration); git was slow, so new files are missing',
      KNOWN,
    ]);
    start(dir);
    expect(linesOf(dir)).toEqual(right);
  });

  it('always has some time to read at a start, however late Node.js was', () => {
    const dir = knownProject();
    writeFiles(dir, { 'b.ts': 'export const LATER = 1;\n' });
    vi.spyOn(performance, 'now').mockReturnValue(10_000);
    const payload = { hook_event_name: 'SessionStart', source: 'startup' };
    duplicates.answer({ payload }, { projectDir: dir, home: HOME });
    expect(linesOf(dir)).toHaveLength(3);
  });
});
