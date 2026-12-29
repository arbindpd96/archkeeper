import { symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { auditAt, audited, auditIn } from './doctor-audit-helpers.js';
import { line, watchedView } from './doctor-projects.js';
import { canSymlink, realTemp } from './helpers.js';

describe('MEM-28, a make or just target that is not there', () => {
  const memory = (command: string): Record<string, string> => ({
    'CLAUDE.md': `Run \`${command}\` first.\n`,
  });

  it.each([
    ['make', 'Makefile', 'build:\n\ttrue\n'],
    ['make', 'GNUmakefile', '%.o: %.c\n\ttrue\nbuild: a.o\n'],
    ['make', 'Makefile', 'X := a:b\nbuild:\n\ttrue\n'],
    ['just', 'justfile', 'build:\n  true\n'],
  ])('reports %s deploy with a %s that lacks it', (program, file, text) => {
    expect(audited({ ...memory(`${program} deploy`), [file]: text })).toEqual(['MEM-28 warn CLAUDE.md:1']);
    expect(audited({ ...memory(`${program} build`), [file]: text })).toEqual([]);
  });

  it.each<[string, string, Record<string, string>]>([
    ['a phony target', 'make deploy', { Makefile: '.PHONY: build deploy\n' }],
    ['a target on a continued line', 'make deploy', { Makefile: 'deploy \\\n  build:\n\ttrue\n' }],
    ['an include', 'make deploy', { Makefile: 'include x.mk\nbuild:\n' }],
    ['a pattern', 'make build-web', { Makefile: 'build-%:\n\ttrue\n' }],
    ['a target from a variable', 'make deploy', { Makefile: '$(ALL):\n\ttrue\n' }],
    ['a rule for all else', 'make deploy', { Makefile: '.DEFAULT:\n\ttrue\n' }],
    ['a file of that name', 'make deploy', { Makefile: 'build:\n', deploy: '' }],
    ['another folder', 'make -C web deploy', { Makefile: 'build:\n' }],
    ['another folder in one word', 'make -Cweb deploy', { Makefile: 'build:\n' }],
    ['another folder by a long flag', 'make --directory=web deploy', { Makefile: 'build:\n' }],
    ['another file', 'make -fother.mk deploy', { Makefile: 'build:\n' }],
    ['no Makefile', 'make deploy', {}],
    ['a file make builds it from', 'make hello', { Makefile: 'build:\n', 'hello.c': '' }],
    ['prose', 'make sure', { Makefile: 'build:\n' }],
    ['prose about just', 'just works', { justfile: 'build:\n' }],
    ['a variable', 'make $TARGET', { Makefile: 'build:\n' }],
    ['an alias', 'just d', { justfile: 'alias d := deploy\ndeploy:\n  true\n' }],
    ['a recipe with arguments', 'just deploy', { justfile: "deploy env='x':\n  true\n" }],
    ['a justfile module', 'just deploy', { justfile: 'mod web\nbuild:\n' }],
  ])('says nothing of %s', (_name, command, files) => {
    expect(audited({ ...memory(command), ...files })).toEqual([]);
  });

  it('reports a just recipe beside a file of its name, which just never builds', () => {
    const files = { justfile: 'build:\n', 'hello.c': '' };
    expect(audited({ ...memory('just hello'), ...files })).toEqual(['MEM-28 warn CLAUDE.md:1']);
  });

  it('names the targets there are, and no variable or special name', () => {
    const Makefile =
      'SHELL := /bin/bash\nX ::= a\nIMAGE = local:5000\n.DEFAULT_GOAL := dev\n.SUFFIXES: .c\ndev: export Y := 1\ndev:\n';
    const [found] = auditIn({ ...memory('make deploy'), Makefile });
    expect(found?.fix).toBe('correct the name, or add the target; the file has dev.');
  });

  it('only notes a target when another Makefile may have it, or in a document', () => {
    const file = { Makefile: 'build:\n' };
    expect(audited({ ...memory('make deploy'), ...file, 'web/Makefile': 'deploy:\n' })).toEqual([
      'MEM-28 info CLAUDE.md:1',
    ]);
    expect(audited({ ...file, 'CLAUDE.md': '@a.md\n', 'a.md': 'Run `make deploy`.\n' })).toEqual([
      'MEM-28 info a.md:1',
    ]);
  });

  it.skipIf(!canSymlink())('does not read a Makefile that links to a private file', () => {
    const dir = realTemp({ ...memory('make deploy'), id_rsa: 'build:\n' });
    symlinkSync('id_rsa', path.join(dir, 'Makefile'));
    const { view, opened } = watchedView(dir);
    expect(auditAt(dir, view).map(line)).toEqual(['MEM-19 info CLAUDE.md:1']);
    expect(opened).toEqual(['CLAUDE.md']);
  });

  it('says that it could not check one that is a folder or too large to read', () => {
    for (const files of [{ 'Makefile/a.txt': '' }, { Makefile: `build:\n${'#'.repeat(4_194_304)}` }]) {
      expect(audited({ ...memory('make deploy'), ...files })).toEqual(['MEM-19 info CLAUDE.md:1']);
    }
  });
});

describe('MEM-29, an install with another package manager', () => {
  const pnpm = { 'package.json': '{}', 'pnpm-lock.yaml': '' };
  const memory = { 'CLAUDE.md': '```sh\nnpm install\n```\n' };

  it('reports it, by the lockfile or the packageManager field', () => {
    expect(audited({ ...memory, ...pnpm })).toEqual(['MEM-29 warn CLAUDE.md:2']);
    expect(audited({ ...memory, 'package.json': '{"packageManager":"yarn@4.0.0"}' })).toEqual([
      'MEM-29 warn CLAUDE.md:2',
    ]);
  });

  it.each<[string, Record<string, string>]>([
    ['the right one', { ...pnpm, 'CLAUDE.md': '`pnpm install`\n' }],
    ['a choice of several', { ...pnpm, 'CLAUDE.md': '`npm install`\n\n`pnpm install`\n' }],
    ['one line that names both', { ...pnpm, 'CLAUDE.md': 'Use pnpm, as `npm install` is slow.\n' }],
    ['a global tool', { ...pnpm, 'CLAUDE.md': '`npm install -g`\n' }],
    ['one package', { ...pnpm, 'CLAUDE.md': '`npm install zod`\n' }],
    ['no lockfile', { 'CLAUDE.md': '`pnpm install`\n', 'package.json': '{}' }],
    ['two lockfiles', { ...memory, ...pnpm, 'yarn.lock': '' }],
    ['no package.json', { ...memory, 'pnpm-lock.yaml': '' }],
    [
      'a package of its own',
      { ...pnpm, 'CLAUDE.md': '@web/a.md\n', 'web/a.md': '`npm ci`\n', 'web/package.json': '{}' },
    ],
  ])('says nothing of %s', (_name, files) => {
    expect(audited(files)).toEqual([]);
  });
});

describe('the fix of MEM-29', () => {
  const fixIn = (lockfile: string, command: string): string | undefined =>
    auditIn({ 'package.json': '{}', [lockfile]: '', 'CLAUDE.md': `\`${command}\`\n` })[0]?.fix;

  it.each([
    ['pnpm-lock.yaml', 'npm install', 'change it to `pnpm install`.'],
    ['pnpm-lock.yaml', 'npm ci', 'change it to `pnpm install --frozen-lockfile`.'],
    ['bun.lock', 'npm ci', 'change it to `bun install --frozen-lockfile`.'],
    [
      'yarn.lock',
      'npm ci',
      'change it to `yarn install --frozen-lockfile`, or from Yarn 2 on to `yarn install --immutable`.',
    ],
    ['package-lock.json', 'pnpm install --frozen-lockfile', 'change it to `npm ci`.'],
    ['package-lock.json', 'yarn install --immutable', 'change it to `npm ci`.'],
  ])('with %s for %s keeps the lockfile as strict', (lockfile, command, fix) => {
    expect(fixIn(lockfile, command)).toBe(fix);
  });
});

describe('MEM-29 after a "not"', () => {
  const found = (text: string): string[] =>
    audited({ 'package.json': '{}', 'pnpm-lock.yaml': '', 'CLAUDE.md': `${text}\n` });

  it.each([
    'Do not use `npm install`.',
    "Don't run `npm install` here.",
    'You cannot use `npm ci`.',
    'In this repository you must not\nrun `npm install`.',
  ])('says nothing of %s', (text) => {
    expect(found(text)).toEqual([]);
  });

  it.each([
    ['If it does not work, run `npm install`.', 'info'],
    ['Do not forget `npm install`.', 'warn'],
    ['Do not commit. Run `npm install`.', 'warn'],
  ])('still reports %s', (text, severity) => {
    expect(found(text)).toEqual([`MEM-29 ${severity} CLAUDE.md:1`]);
  });
});

describe('MEM-29 in a sentence', () => {
  it.each([
    ['`npm install` breaks the workspace.', 'info'],
    ['`npm install` is slow here.', 'info'],
    ['`npm install` installs what the tests need.', 'warn'],
    ['Run `npm install` first.', 'warn'],
  ])('reads %s as %s', (text, severity) => {
    const files = { 'package.json': '{}', 'pnpm-lock.yaml': '', 'CLAUDE.md': `${text}\n` };
    expect(audited(files)).toEqual([`MEM-29 ${severity} CLAUDE.md:1`]);
  });
});

function many(count: number, make: (index: string) => string): string {
  return Array.from({ length: count }, (_, index) => make(String(index))).join('');
}

function excluding(patterns: readonly string[]): Record<string, string> {
  return { 'CLAUDE.md': 'x\n', '.claude/settings.json': JSON.stringify({ claudeMdExcludes: patterns }) };
}

describe('a project made to break the audit', () => {
  const gap = ' '.repeat(300_000);
  // A slow Windows machine in CI took 3,031 ms for the folders; the other systems hold the tight limit.
  const budgetMs = process.platform === 'win32' ? 10_000 : 3_000;

  it.each<[string, Record<string, string>]>([
    ['joiners on one line', { 'CLAUDE.md': `a${'\u200d'.repeat(300_000)}\n` }],
    ['letters on one line', { 'CLAUDE.md': `\u00e9${'a'.repeat(1_000_000)}\n` }],
    ['folders on one line', { 'CLAUDE.md': many(8_000, () => '@docs ') }],
    ['spaces around a folder', { 'CLAUDE.md': `x${gap}@docs${gap}\n` }],
    [
      'targets',
      {
        'CLAUDE.md': many(5_000, (at) => `\`make t${at}\`\n\n`),
        Makefile: many(5_000, (at) => `a${at}:\n`),
      },
    ],
    [
      'installs on one line',
      { 'CLAUDE.md': many(5_000, () => '`npm install` '), 'package.json': '{}', 'yarn.lock': '' },
    ],
    ['spaces in a Makefile', { 'CLAUDE.md': '`make x`\n', Makefile: `${gap}a%${gap}:\n` }],
    ['percent signs in a Makefile', { 'CLAUDE.md': '`make x`\n', Makefile: `${'%'.repeat(200_000)}.o:\n` }],
    ['targets on one line', { 'CLAUDE.md': '`make x`\n', Makefile: `${'a '.repeat(500_000)}:\n` }],
    [
      'parts beside a sample word',
      { 'CLAUDE.md': `ghp_${'a1B2'.repeat(9)} example${',a'.repeat(500_000)}\n` },
    ],
    ['spaces after paths:', { '.claude/rules/a.md': `---\npaths:${' '.repeat(200_000)}x\n---\n` }],
    ['dashes in a rule', { '.claude/rules/a.md': `---\n${'- '.repeat(200_000)}\npaths:\n${gap}x\n---\n` }],
    ['stars in one pattern', excluding(['*a'.repeat(100_000)])],
    ['patterns', excluding(Array.from({ length: 2_000 }, () => '**/*'.repeat(50)))],
  ])('stays quick on many %s', (_name, files) => {
    const dir = realTemp({ 'docs/a.md': '', ...files });
    const start = performance.now();
    auditAt(dir);
    expect(performance.now() - start).toBeLessThan(budgetMs);
  });

  it.skipIf(!canSymlink())('ends on links that lead to each other', () => {
    const dir = realTemp({ 'CLAUDE.md': '`make x`\n', '.claude/rules/a.md': '' });
    symlinkSync('Makefile', path.join(dir, 'Makefile'));
    symlinkSync('.clinerules', path.join(dir, '.clinerules'));
    symlinkSync('.', path.join(dir, '.claude/rules/up'));
    expect(auditAt(dir)).toEqual([]);
  });
});
