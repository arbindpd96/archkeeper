import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { calmPrograms, GUARD, installed, reportOf, treeOf } from './doctor-install-helpers.js';
import { git, realTemp, writeFiles } from './helpers.js';
import { type InitRan, runDoctor } from './init-helpers.js';
import { SECRET_SAMPLES } from './secret-samples.js';

function doctor(dir: string, ...args: string[]): Promise<InitRan> {
  return runDoctor(dir, args, { brand: BRAND, programs: calmPrograms() });
}

async function scoreAt(dir: string): Promise<number | null> {
  return reportOf((await doctor(dir, '--json')).stdout).score.value;
}

/** The only text a badge may be: fixed words around a number. */
const BADGE = new RegExp(
  `^!\\[${BRAND.displayName} doctor: memory files \\d{1,3}/100(?: \\(partial\\))?\\]\\(https://img\\.shields\\.io/badge/[\\w%-]+\\)\\n$`,
  'u',
);

describe('the score of a project', () => {
  it('falls or stays with each problem added, and is 100 again without them', async () => {
    const dir = realTemp({ 'CLAUDE.md': 'Use tabs.\n', 'docs/a.md': '' });
    const scores = [await scoreAt(dir)];
    const problems = [
      '@gone.md',
      '@docs',
      'See `docs/none.md`.',
      'Write clean code.',
      'a\u200b\u200bb',
      'x\n'.repeat(250),
    ];
    for (const problem of problems) {
      appendFileSync(path.join(dir, 'CLAUDE.md'), `\n${problem}\n`);
      scores.push(await scoreAt(dir));
    }
    expect(scores).toEqual([100, 80, 76, 72, 72, 58, 55]);
    writeFiles(dir, { 'CLAUDE.md': 'Use tabs.\n' });
    expect(await scoreAt(dir)).toBe(100);
  });

  it('is the same with and without the kit, and a broken hook does not lower it', async () => {
    const dir = await installed();
    expect(await scoreAt(dir)).toBe(100);
    writeFiles(dir, { [GUARD]: '// weak\n' });
    const ran = await doctor(dir, '--json');
    expect([ran.code, reportOf(ran.stdout).score.value]).toEqual([1, 100]);
  });

  it('leaves out a file that git ignores, which a teammate does not have', async () => {
    const dir = realTemp({ 'CLAUDE.md': 'Use tabs.\n', 'CLAUDE.local.md': '@gone.md\n' });
    git(dir, 'init', '-q');
    expect(await scoreAt(dir)).toBe(100);
  });

  it('falls once for a git conflict, whatever scripts its two sides name, and for each script around it', async () => {
    const sides = '<<<<<<< HEAD\nRun `npm run a`.\n=======\nRun `npm run b`.\n>>>>>>> other\n';
    const files = { 'package.json': '{ "scripts": {} }', 'CLAUDE.md': sides };
    expect(await scoreAt(realTemp(files))).toBe(80);
    expect(await scoreAt(realTemp({ ...files, 'CLAUDE.md': `${sides}Run \`npm run c\`.\n` }))).toBe(76);
  });

  it('is in --json with its version, and null without a memory file', async () => {
    const score = async (files: Record<string, string>): Promise<object> =>
      reportOf((await doctor(realTemp(files), '--json')).stdout).score;
    expect(await score({ 'CLAUDE.md': '@gone.md\n' })).toEqual({ version: 1, value: 80, partial: false });
    expect(await score({ 'a.txt': '' })).toEqual({ version: 1, value: null, partial: false });
  });
});

describe('doctor --badge', () => {
  it.each([
    ['an error', '@gone.md\n', [1, 1]],
    ['a warning', '@docs\n', [0, 1]],
    ['nothing', 'Use tabs.\n', [0, 0]],
  ])('prints only the badge, writes nothing and exits as without it on %s', async (_name, text, codes) => {
    const dir = realTemp({ 'CLAUDE.md': text, 'docs/a.md': '' });
    const before = treeOf(dir);
    const runs = [await doctor(dir, '--badge'), await doctor(dir, '--badge', '--strict')];
    expect(runs.map(({ code }) => code)).toEqual(codes);
    expect([(await doctor(dir)).code, (await doctor(dir, '--strict')).code]).toEqual(codes);
    for (const { stdout, stderr } of runs) {
      expect(stdout).toMatch(BADGE);
      expect(stderr).toBe('');
    }
    expect(treeOf(dir)).toEqual(before);
  });

  it('holds nothing from the project, whatever its files and folders are called', async () => {
    const [, secret] = SECRET_SAMPLES.find(([kind]) => kind === 'AWS access key') ?? ['', 'none'];
    const name = `x](evil) ${secret}`;
    const dir = path.join(realTemp(), name);
    writeFiles(dir, {
      'CLAUDE.md': `@${secret}.md\n\n![a](https://evil.example)\n`,
      [`.claude/rules/${name}.md`]: '<<<<<<< HEAD\nOurs.\n=======\nTheirs.\n>>>>>>> branch\n',
    });
    const { code, stdout, stderr } = await doctor(dir, '--badge');
    expect([code, stderr]).toEqual([1, '']);
    expect(stdout).toMatch(BADGE);
    expect(stdout).not.toMatch(/evil/u);
    expect(stdout).not.toContain(secret);
  });

  it('prints nothing on stdout where there is no score, and says so on stderr', async () => {
    const { code, stdout, stderr } = await doctor(realTemp({ 'a.txt': '' }), '--badge');
    expect([code, stdout]).toEqual([0, '']);
    expect(stderr).toBe('No badge, since this folder has no shared memory file that loads at launch.\n');
  });

  it('is refused with --json, which holds the score', async () => {
    const { code, stdout, stderr } = await doctor(realTemp({ 'CLAUDE.md': '' }), '--badge', '--json');
    expect([code, stdout]).toEqual([1, '']);
    expect(stderr).toContain('--badge: cannot be used with --json');
  });
});
