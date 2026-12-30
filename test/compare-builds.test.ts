import { execFileSync } from 'node:child_process';
import { readFileSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { canSymlink, REPO_ROOT, runScript, tempDir, writeFiles, type RunResult } from './helpers.js';

const BUILD = { 'dist/cli.mjs': 'export {};\n', 'dist/hooks/guard.mjs': 'export const a = 1;\n' };

const compare = (...args: string[]): RunResult => runScript('scripts/compare-builds.mjs', { args });

function folder(files: Record<string, string>): string {
  const dir = tempDir();
  writeFiles(dir, files);
  return dir;
}

/** Packs `dir` as npm does, with its files under `top`. */
function tarball(dir: string, ...tops: string[]): string {
  const file = path.join(tempDir(), 'kit.tgz');
  execFileSync('tar', ['-czf', path.basename(file), '-C', dir, ...tops], { cwd: path.dirname(file) });
  return file;
}

const packed = (files: Record<string, string>): string => {
  const named = Object.entries(files).map(([name, text]) => [`package/${name}`, text]);
  return tarball(folder(Object.fromEntries(named) as Record<string, string>), 'package');
};

describe.each([
  ['two folders', folder, ''],
  ['two tarballs', packed, 'package/'],
])('compare-builds on %s', (_kind, make, prefix) => {
  it('passes when every file is the same, and prints the sums', () => {
    const result = compare(make(BUILD), make(BUILD));
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(new RegExp(`^[0-9a-f]{64} {2}${prefix}dist/cli\\.mjs$`, 'm'));
    expect(result.stdout).toContain('2 files are the same in both');
  });

  it.each<[string, Record<string, string>, string]>([
    ['a changed byte', { ...BUILD, 'dist/hooks/guard.mjs': 'export const a = 2;\n' }, 'changed: '],
    ['a missing file', { 'dist/cli.mjs': BUILD['dist/cli.mjs'] }, 'only in '],
  ])('fails on %s', (_name, files, problem) => {
    const result = compare(make(BUILD), make(files));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(problem);
    expect(result.stderr).toContain(`"${prefix}dist/hooks/guard.mjs"`);
  });

  it('fails on an extra file', () => {
    const second = make({ ...BUILD, 'dist/extra.mjs': '' });
    const result = compare(make(BUILD), second);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`only in ${second}: "${prefix}dist/extra.mjs"`);
  });
});

describe('compare-builds', () => {
  it('fails on a second top folder in the tarball, whose files npm would install over the first', () => {
    const files = { 'package/dist/cli.mjs': 'a\n', 'other/dist/cli.mjs': 'b\n' };
    const result = compare(packed({ 'dist/cli.mjs': 'a\n' }), tarball(folder(files), 'package', 'other'));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('"other/dist/cli.mjs"');
  });

  it.skipIf(!canSymlink())('refuses a symlink, even one to the same content', () => {
    const linked = folder(BUILD);
    symlinkSync('cli.mjs', path.join(linked, 'dist/copy.mjs'));
    const result = compare(folder({ ...BUILD, 'dist/copy.mjs': BUILD['dist/cli.mjs'] }), linked);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('"dist/copy.mjs" is neither a file nor a folder');
  });

  it('fails when there is nothing to compare', () => {
    expect(compare(tempDir(), tempDir()).stderr).toContain('it holds no files');
    const missing = compare(folder(BUILD), path.join(tempDir(), 'missing'));
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain('cannot read');
  });

  it.each([[[]], [['one']], [['one', 'two', 'three']]])('rejects the arguments %j with usage', (args) => {
    const result = compare(...args);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('Usage: node scripts/compare-builds.mjs');
  });

  it.each([
    ['ci.yml', 'reproducible-build'],
    ['ci.yml', 'release-dry-run'],
    ['release.yml', 'rebuild'],
  ])('is what %s runs in its job %s', (file, job) => {
    const workflow = readFileSync(path.join(REPO_ROOT, '.github/workflows', file), 'utf8');
    const text = workflow.split(/^ {2}(?=[\w-]+:$)/m).find((part) => part.startsWith(`${job}:\n`));
    expect(text).toMatch(/^ +(?:run: |if ! )?node scripts\/compare-builds\.mjs /m);
  });
});
