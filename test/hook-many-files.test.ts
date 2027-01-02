import * as childProcess from 'node:child_process';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { weakerLine, largeLine } from '../src/hooks/runtime/proof/weaker.js';
import { type WorkChange, workChange } from '../src/hooks/runtime/proof/work-change.js';
import { isWorkFile } from '../src/hooks/runtime/work-files.js';
import { tempRepo, writeFiles } from './helpers.js';

vi.mock('node:child_process', async (original) => {
  const actual = await original<typeof childProcess>();
  return { ...actual, spawnSync: vi.fn(actual.spawnSync) };
});

const actual = await vi.importActual<typeof childProcess>('node:child_process');
/** The most characters Windows takes for a program and its arguments. */
const WINDOWS_LIMIT = 32_767;
const FILES = 400;
const long = (folder: string, at: number): string =>
  `${folder}/${'a folder with quite a long name/'.repeat(3)}part-${String(at)}`;
const filled = (folder: string, end: string, text: string): Record<string, string> =>
  Object.fromEntries(Array.from({ length: FILES }, (_, at) => [`${long(folder, at)}${end}`, text]));

const lineLength = (program: string, args: readonly string[]): number =>
  [program, ...args].reduce((sum, word) => sum + word.length + (word.includes(' ') ? 3 : 1), 0);

// As Windows answers: a longer command does not start at all.
beforeEach(() => {
  const limited = (program: string, args: readonly string[], options: object): unknown =>
    lineLength(program, args) > WINDOWS_LIMIT
      ? { status: null, signal: null, stdout: '', stderr: '', error: new Error('spawnSync ENAMETOOLONG') }
      : actual.spawnSync(program, args, options);
  vi.mocked(childProcess.spawnSync).mockImplementation(limited as never);
});

function changeOf(dir: string): WorkChange {
  const change = workChange(dir, isWorkFile);
  if (change === undefined) throw new Error('git could not say what changed');
  return change;
}

describe('a change with more file names than one command takes on Windows', () => {
  it('is counted whole for the line about a large change', () => {
    const dir = tempRepo(filled('src', '.ts', 'export {};\n'));
    writeFiles(dir, filled('src', '.ts', 'export const a = 1;\n'));
    expect(largeLine(changeOf(dir))).toContain(
      `this change is ${String(2 * FILES)} lines in ${String(FILES)} files`,
    );
  });

  it('is read whole for the line about weaker tests', () => {
    const dir = tempRepo(filled('test', '.test.ts', "it('a', () => {});\n"));
    writeFiles(dir, filled('test', '.test.ts', "it.skip('a', () => {});\n"));
    expect(weakerLine(changeOf(dir))).toContain(`${String(FILES)} tests skipped`);
  });

  it('has the files inside each of its new folders', () => {
    const dir = tempRepo({ 'src/a.ts': 'export {};\n' });
    const folders = Object.fromEntries(
      Array.from({ length: FILES }, (_, at) => [`src/${'a long name '.repeat(8)}${String(at)}/a.ts`, '1;\n']),
    );
    writeFiles(dir, folders);
    expect([...changeOf(dir).untracked].sort()).toEqual(Object.keys(folders).sort());
  });
});
