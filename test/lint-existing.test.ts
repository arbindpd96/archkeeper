import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { enqueue } from '../src/cli/init-lint.js';
import { LINTERS } from '../src/core/lint-configs.js';
import { fixtureCopy, realTemp, writeFiles } from './helpers.js';
import { runInit, runUpdate } from './init-helpers.js';
import { ALL, created, ESLINT, leftAlone, packageWith, project, RUFF, TARGETS, TS } from './lint-helpers.js';
import { read } from './update-helpers.js';

const OWN = LINTERS.flatMap(({ target, configs }) => configs.map((file) => [file, target] as const));
const OTHER = LINTERS.flatMap(({ target, otherConfigs }) =>
  otherConfigs.map((file) => [file, target] as const),
);

describe('a project that has linting set up', () => {
  it('may have it under every name the linters read', () => {
    const scripts = ['js', 'mjs', 'cjs', 'ts', 'mts', 'cts'].map((ending) => `eslint.config.${ending}`);
    const old = ['', '.js', '.cjs', '.yaml', '.yml', '.json'].map((ending) => `.eslintrc${ending}`);
    const names = OWN.map(([file]) => file);
    expect(names.toSorted()).toEqual([...scripts, ...old, 'ruff.toml', '.ruff.toml'].toSorted());
  });

  it.each(OWN)('keeps %s, and init only prints its settings as a diff', async (file, target) => {
    const dir = project({ ...ALL, [file]: '# mine\n' });
    const stdout = await leftAlone(dir, target);
    expect(read(dir, file)).toBe('# mine\n');
    expect(created(dir).includes(target)).toBe(file === target);
    expect(stdout).toContain(`\n${file} sets up `);
    expect(stdout).toContain('so the kit leaves it as it is.\nTo take these settings over, ');
    expect(stdout).toContain(`\n--- /dev/null\n+++ b/${target}\n@@ -0,0 +1,`);
    expect(stdout).not.toContain('# mine');
  });

  it.each(OTHER)('with %s of another linter gets no config and no diff', async (file, target) => {
    const dir = project({ ...ALL, [file]: '{}\n' });
    const stdout = await leftAlone(dir, target);
    expect(created(dir)).not.toContain(target);
    expect(stdout).toContain(`\n${file} sets up another linter, so the kit adds no ${target}.\n`);
    expect(stdout).not.toContain(`+++ b/${target}`);
  });

  it.each([
    ['package.json', packageWith({ eslintConfig: {} }), ESLINT, 'into an eslint.config file'],
    ['package.json', packageWith({ scripts: { lint: 'eslint -c conf/lint.js .' } }), ESLINT, 'into an'],
    ['package.json', packageWith({ devDependencies: { xo: '1' } }), ESLINT, 'another linter'],
    ['package.json', packageWith({ standard: {} }), ESLINT, 'another linter'],
    ['pyproject.toml', '[tool.ruff.lint]\nselect = ["E"]\n', RUFF, 'with [lint] as [tool.ruff.lint]'],
    ['pyproject.toml', '[tool.pylint.main]\njobs = 1\n', RUFF, 'another linter'],
    ['setup.cfg', '[metadata]\nname = a\n\n[flake8]\n', RUFF, 'another linter'],
    ['tox.ini', '[pylint.main]\n', RUFF, 'another linter'],
    [
      'pyproject.toml',
      '[dependency-groups]\ndev = ["ruff>=0.15"]\n',
      RUFF,
      'with [lint] as [tool.ruff.lint]',
    ],
    ['pyproject.toml', '[dependency-groups]\ndev = ["pylint"]\n', RUFF, 'another linter'],
    ['requirements-dev.txt', 'ruff==0.15.0\n', RUFF, 'into a ruff.toml'],
    ['requirements-dev.txt', 'pytest\nflake8\n', RUFF, 'another linter'],
    ['Pipfile', '[dev-packages]\nruff = "*"\n', RUFF, 'into a ruff.toml'],
    ['pylock.dev.toml', '[[packages]]\nname = "flake8"\n', RUFF, 'another linter'],
    ['.pre-commit-config.yaml', 'repos:\n  - hooks:\n      - id: ruff-check\n', RUFF, 'into a ruff.toml'],
    ['.pre-commit-config.yaml', 'repos:\n  - hooks:\n      - id: flake8\n', RUFF, 'another linter'],
  ])('in %s (%s) keeps it', async (file, text, target, says) => {
    const dir = project({ ...ALL, [file]: text });
    const stdout = await leftAlone(dir, target);
    expect(read(dir, file)).toBe(text);
    expect(created(dir)).not.toContain(target);
    const lines = stdout.split('\n');
    const at = lines.findIndex((line) => line.startsWith(`${file} sets up `));
    expect(lines.slice(at, at + 2).join('\n')).toContain(says);
  });

  it.each([
    ['../eslint.config.js', '', ESLINT],
    ['../../.eslintrc.json', '{}', ESLINT],
    ['../package.json', packageWith({ eslintConfig: {} }), ESLINT],
    ['../pyproject.toml', '[tool.ruff]\n', RUFF],
    ['packages/web/.eslintrc.json', '{}', ESLINT],
    ['services/api/pyproject.toml', '[tool.ruff]\n', RUFF],
    ['requirements/dev.txt', 'ruff\n', RUFF],
  ])('in another folder, %s, gets no config of its own', async (file, text, target) => {
    const dir = path.join(realTemp(), 'mono', 'app');
    writeFiles(dir, { ...ALL, [file]: text });
    expect(await leftAlone(dir, target)).toContain(`\n${file} sets up `);
    expect(created(dir)).not.toContain(target);
  });

  it('does not count configs of installed packages, or a plain package.json and pyproject.toml elsewhere', async () => {
    const dir = path.join(realTemp(), 'mono', 'app');
    const installed = { 'node_modules/a/.eslintrc': '{}', '.venv/lib/a/ruff.toml': '' };
    const plain = { '../package.json': '{}', '../pyproject.toml': '[project]\n', 'web/package.json': '{}' };
    writeFiles(dir, { ...ALL, ...installed, ...plain });
    expect((await runInit(dir, ['--yes'])).code).toBe(0);
    expect(created(dir)).toEqual(TARGETS);
  });

  it('counts as set up when it has more folders than the kit searches', async () => {
    const dir = project(ALL);
    for (let at = 0; at <= 2000; at += 1) mkdirSync(path.join(dir, 'data', String(at)), { recursive: true });
    const stdout = await leftAlone(dir, ESLINT);
    expect(stdout).toMatch(/^data\/\d+ was not read and may set up ESLint, so the kit adds no /m);
    expect(created(dir)).toEqual([]);
  });

  it('gets the diff with --dry-run too, a hint without it, and nothing from update', async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--dry-run'])).stdout).toContain(`+++ b/${ESLINT}`);
    const short = (await runInit(dir, ['--yes'])).stdout;
    expect(short).not.toContain(ESLINT);
    const more = 'Add --verbose to list every file and see';
    expect(short).toContain(`  Your ESLint setup stays as it is. ${more} the kit's settings.\n`);
    expect((await runUpdate(dir, ['--check', '--verbose'])).stdout).not.toContain(ESLINT);
    const biome = await runInit(project({ ...TS, 'biome.json': '{}\n' }), ['--yes']);
    expect(biome.stdout).toContain(`  Your linter setup stays as it is. ${more} why.\n`);
    const both = await runInit(project({ ...ALL, '.eslintrc': '{}', 'ruff.toml': '' }), ['--yes']);
    expect(both.stdout).toContain(`  Your linter setup stays as it is. ${more} the kit's settings.\n`);
  });

  it('is searched without overflowing the stack where one folder holds very many', () => {
    const queue: string[] = [];
    enqueue(queue, Array<string>(1_000_000).fill('data'));
    expect(queue.length).toBeGreaterThan(2000);
    expect(queue.length).toBeLessThan(5000);
  });
});
