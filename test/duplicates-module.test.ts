import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { git, tempRepo, writeFiles } from './helpers.js';
import { runInit, runModules, runUpdate } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { terminal } from './look-helpers.js';
import { read } from './update-helpers.js';

const GO = { 'go.mod': 'module example.com/app\n' };
const TYPESCRIPT = { 'package.json': '{"name":"app"}\n', 'tsconfig.json': '{}\n' };

/** Where the project is told of the list: its hook, the hook's entry and the line in CLAUDE.md. */
function traces(dir: string): boolean[] {
  return [
    existsSync(path.join(dir, TEST_BRAND.hookDir, 'duplicates.mjs')),
    read(dir, '.claude/settings.json').includes('duplicates.mjs'),
    read(dir, 'CLAUDE.md').includes('code-index.txt'),
  ];
}

async function fullOf(files: Readonly<Record<string, string>>): Promise<string> {
  const dir = tempRepo(files);
  expect((await runInit(dir, ['--yes', '--preset', 'full'])).code).toBe(0);
  return dir;
}

describe('the duplicate check and its list, by the languages of the project', () => {
  it.each<[string, Readonly<Record<string, string>>, boolean]>([
    ['TypeScript', TYPESCRIPT, true],
    ['JavaScript', { 'package.json': '{"name":"app"}\n' }, true],
    ['Python', { 'pyproject.toml': '[project]\nname = "app"\n' }, true],
    ['Python beside Go', { ...GO, 'pyproject.toml': '[project]\nname = "app"\n' }, true],
    ['Go', GO, false],
    ['Rust', { 'Cargo.toml': '[package]\nname = "app"\n' }, false],
  ])('in a project of %s', async (_, files, isThere) => {
    expect(traces(await fullOf(files))).toEqual([isThere, isThere, isThere]);
  });

  it('come and go with an update, as such a language does', async () => {
    const dir = await fullOf(GO);
    writeFiles(dir, TYPESCRIPT);
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect(traces(dir)).toEqual([true, true, true]);
    for (const file of Object.keys(TYPESCRIPT)) rmSync(path.join(dir, file));
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect(traces(dir)).toEqual([false, false, false]);
  });
});

describe('the duplicate check where only source files show the language', () => {
  const PRICE = { 'web/src/price.ts': 'export const priceWithTax = (net: number): number => net * 1.19;\n' };
  const FULL = ['--yes', '--preset', 'full'];
  const screen = { terminal: terminal({ columns: 120 }) };
  const shown = (stdout: string): string => stripVTControlCharacters(stdout).replace(/\s+/gu, ' ');

  it.each<[string, Readonly<Record<string, string>>, boolean]>([
    ['a folder below holds TypeScript', { ...GO, ...PRICE }, true],
    ['a folder below holds Python', { ...GO, 'tools/build_all.py': 'def build():\n    return 1\n' }, true],
    ['there is Go alone', { ...GO, 'main.go': 'package main\n' }, false],
    ['git ignores that folder', { ...GO, ...PRICE, '.gitignore': 'web/\n' }, false],
  ])('looks where %s', async (_, files, isThere) => {
    const dir = tempRepo(files);
    expect((await runInit(dir, FULL)).code).toBe(0);
    expect(traces(dir)).toEqual([isThere, isThere, isThere]);
  });

  it('counts a file that git does not track yet at setup, and keeps the part for it', async () => {
    const dir = tempRepo(GO);
    writeFiles(dir, PRICE);
    await runInit(dir, FULL);
    expect(traces(dir)).toEqual([true, true, true]);
    expect((await runUpdate(dir, ['--check'])).code).toBe(0);
  });

  it('is added by no update for a file that git does not track', async () => {
    const dir = tempRepo(GO);
    await runInit(dir, FULL);
    writeFiles(dir, PRICE);
    expect((await runUpdate(dir, ['--check'])).code).toBe(0);
    const { stdout } = await runModules(dir);
    expect(shown(stdout)).toContain(
      'needs TypeScript/JavaScript or Python, and git tracks no such file here',
    );
  });

  it('stays as it was when git gives no answer, and nothing is said about the project', async () => {
    const withPart = tempRepo({ ...GO, ...PRICE });
    const without = tempRepo(GO);
    for (const dir of [withPart, without]) await runInit(dir, FULL);
    git(without, 'add', '-A');
    vi.stubEnv('PATH', '');
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    expect((await runUpdate(withPart, ['--check'])).code).toBe(0);
    await runUpdate(withPart, ['--yes']);
    expect(traces(withPart)).toEqual([true, true, true]);
    await runInit(withPart, FULL);
    expect(traces(withPart)).toEqual([true, true, true]);
    const { code, stdout } = await runUpdate(without, ['--check']);
    expect(code).toBe(0);
    expect(shown(stdout)).toContain('git did not list the files of this project');
    expect(stdout).not.toContain('this project has none');
  });

  it('comes with the first such file that git tracks, and an update says so', async () => {
    const dir = tempRepo(GO);
    const first = await runInit(dir, FULL, screen);
    expect(shown(first.stdout)).toContain('duplicate-check (reads TypeScript, JavaScript and Python)');
    writeFiles(dir, PRICE);
    git(dir, 'add', 'web');
    const { stdout } = await runUpdate(dir, ['--yes'], screen);
    expect(shown(stdout)).toContain('New part duplicate-check, finds copies in TypeScript');
    expect(traces(dir)).toEqual([true, true, true]);
    expect((await runUpdate(dir, ['--check'])).code).toBe(0);
  });

  it('goes with the last such file, and an update says which part and why', async () => {
    const dir = tempRepo({ ...GO, ...PRICE });
    await runInit(dir, FULL);
    rmSync(path.join(dir, 'web'), { recursive: true });
    git(dir, 'add', '-A');
    const { stdout } = await runUpdate(dir, ['--yes'], screen);
    expect(shown(stdout)).toContain(
      'Left out duplicate-check: it needs TypeScript/JavaScript or Python, and this project has none',
    );
    expect(traces(dir)).toEqual([false, false, false]);
  });
});
