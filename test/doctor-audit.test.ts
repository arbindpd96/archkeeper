import { appendFileSync, renameSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { calmPrograms, installed, reportOf, serious, treeOf } from './doctor-install-helpers.js';
import { canSymlink, fixtureCopy, realTemp, writeFiles } from './helpers.js';
import { type InitRan, runDoctor, runInit } from './init-helpers.js';

// No programs are given, so any that the audit started would throw.
function audit(dir: string, ...args: string[]): Promise<InitRan> {
  return runDoctor(dir, args, { brand: BRAND });
}

function checked(dir: string, ...args: string[]): Promise<InitRan> {
  return runDoctor(dir, args, { brand: BRAND, programs: calmPrograms() });
}

describe('doctor in a project that was never set up', () => {
  it.each([
    ['an error', '@gone.md\n', ['MEM-01 error CLAUDE.md:1'], [1, 1]],
    ['a warning of the audit', '@docs\n', ['MEM-20 warn CLAUDE.md:1'], [0, 1]],
    ['nothing', 'Use tabs.\n', [], [0, 0]],
  ])('audits it, writes nothing, and exits as it does elsewhere on %s', async (_name, text, rows, codes) => {
    const dir = realTemp({ 'CLAUDE.md': text, 'docs/a.md': '' });
    const before = treeOf(dir);
    const plain = await audit(dir, '--json');
    const strict = await audit(dir, '--json', '--strict');
    expect([plain.code, strict.code]).toEqual(codes);
    expect(plain.stderr + strict.stderr).toBe('');
    expect(serious(reportOf(plain.stdout))).toEqual(rows);
    expect(reportOf(strict.stdout)).toMatchObject({ kit: { lock: null }, strict: true, exitCode: codes[1] });
    expect(treeOf(dir)).toEqual(before);
  });

  it('says that only the memory files are checked, which it does not say of an install', async () => {
    const note = 'No install here, so doctor checks only the memory files.';
    expect((await audit(realTemp({ 'CLAUDE.md': '' }))).stdout).toContain(note);
    expect((await checked(await installed())).stdout).not.toContain(note);
  });

  it('gives the findings of the audit, of which an install gets none', async () => {
    const files = { 'docs/a.md': '', Makefile: 'build:\n', '.cursorrules': 'Use tabs.\n' };
    const text = '\n@docs\n\nRun `make deploy`.\n';
    const ids = ({ stdout }: InitRan): string[] => reportOf(stdout).findings.map(({ id }) => id);
    const plain = await audit(realTemp({ ...files, 'CLAUDE.md': text }), '--json');
    expect(ids(plain)).toEqual(expect.arrayContaining(['MEM-20', 'MEM-28', 'MEM-31']));
    const dir = await installed();
    const before = ids(await checked(dir, '--json'));
    writeFiles(dir, files);
    appendFileSync(path.join(dir, 'CLAUDE.md'), text);
    expect(ids(await checked(dir, '--json'))).toEqual(before);
  });

  it('refuses a folder below ~/.claude, where only an install is checked', async () => {
    const home = realTemp({ '.claude/projects/p/CLAUDE.md': '@gone.md\n', 'code/.claude/p/CLAUDE.md': '' });
    const at = (dir: string): Promise<InitRan> =>
      runDoctor(dir, ['--json'], { brand: BRAND, programs: calmPrograms(), home });
    const { code, stdout, stderr } = await at(path.join(home, '.claude/projects/p'));
    expect([code, stdout]).toEqual([1, '']);
    expect(stderr).toContain('is in your Claude Code user folder');
    expect((await at(path.join(home, 'code/.claude/p'))).code).toBe(0);
    const dir = path.join(home, '.claude/projects/app');
    renameSync(await installed(), dir);
    expect(serious(reportOf((await at(dir)).stdout))).toEqual([]);
  });

  it.skipIf(!canSymlink())('refuses one below the folder that ~/.claude links to', async () => {
    const home = realTemp({ 'dot/claude/p/CLAUDE.md': '' });
    symlinkSync('dot/claude', path.join(home, '.claude'));
    const ran = await runDoctor(path.join(home, 'dot/claude/p'), [], { brand: BRAND, home });
    expect([ran.code, ran.stdout]).toEqual([1, '']);
  });

  it.each(['small', 'full'])('gives no error and no warning on the text of the %s preset', async (preset) => {
    for (const name of ['ts-app', 'py-app', 'mixed']) {
      const { dir } = fixtureCopy(name);
      await runInit(dir, ['--yes', '--preset', preset], { brand: BRAND });
      for (const folder of [BRAND.stateDir, BRAND.hookDir]) {
        renameSync(path.join(dir, folder), path.join(realTemp(), 'away'));
      }
      expect(serious(reportOf((await audit(dir, '--json')).stdout)), name).toEqual([]);
    }
  });
});
