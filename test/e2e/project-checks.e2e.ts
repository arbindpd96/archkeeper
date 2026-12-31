import { mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BRAND } from '../../src/core/brand.js';
import { git, REPO_ROOT, writeFiles } from '../helpers.js';
import { uninstallReportOf } from '../update-helpers.js';
import { type InstalledKit, makeKitNext, type Ran, Runner } from './kit.js';
import { Project } from './project.js';
import { changesBetween, readText, snapshot } from './user-edits.js';

const MODULES = path.join(REPO_ROOT, 'node_modules');
const ESLINT = path.join(MODULES, 'eslint/bin/eslint.js');
const PRETTIER = path.join(MODULES, 'prettier/bin/prettier.cjs');
const IGNORE = '.prettierignore';
const CONFIG = 'eslint.config.js';
const LINE = `{ ignores: ['${BRAND.hookDir}/'] }`;

// Every file of the example is linted with types, as `projectService` does, those outside its tsconfig.json included.
const typedConfig = (more = ''): string => `import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ['*.js', '*.ts', 'test/*.ts'] },
      },
    },
  },${more === '' ? '' : `\n  ${more},`}
);
`;

const commentsConfig = (
  more = '',
): string => `import comments from '@eslint-community/eslint-plugin-eslint-comments/configs';
import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(tseslint.configs.base, comments.recommended${more === '' ? '' : `, ${more}`});
`;

const work = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'kit checks é ')));
const runner = new Runner(work);
let kit: InstalledKit;
let next: InstalledKit;

beforeAll(async () => {
  kit = await runner.install((await runner.pack(REPO_ROOT)).tarball, 'kit');
  const source = path.join(work, 'kit next source');
  makeKitNext(kit, source);
  next = await runner.install((await runner.pack(source)).tarball, 'kit next');
});

afterAll(() => {
  rmSync(work, { recursive: true, force: true, maxRetries: 5 });
});

function tool({ dir }: Project, script: string, ...args: string[]): Promise<Ran> {
  return runner.node(script, args, { cwd: dir, log: path.join(work, 'tools.log') });
}

const lint = (project: Project): Promise<Ran> => tool(project, ESLINT, '.', '--max-warnings', '0');
const checkFormat = (project: Project): Promise<Ran> => tool(project, PRETTIER, '--check', '.');

async function expectGreen(project: Project, when: string): Promise<void> {
  for (const ran of [await lint(project), await checkFormat(project)]) {
    expect(ran.code, `${when}\n${ran.stdout}${ran.stderr}`).toBe(0);
  }
}

/** The TypeScript example with this repository's packages, formatted and committed, so both checks are green. */
async function greenProject(name: string, files: Record<string, string> = {}): Promise<Project> {
  const project = new Project(runner, name, 'ts-app', '');
  symlinkSync(MODULES, path.join(project.dir, 'node_modules'), 'junction');
  writeFiles(project.dir, { '.gitignore': 'node_modules\n', ...files });
  expect((await tool(project, PRETTIER, '--write', '.')).code).toBe(0);
  git(project.dir, 'add', '-A');
  git(project.dir, 'commit', '-q', '-m', 'Own checks');
  await expectGreen(project, 'before init');
  return project;
}

describe.concurrent("a project's own ESLint and Prettier", () => {
  it.each(['small', 'medium', 'full'])(
    'stay green after init, update and uninstall with the %s preset',
    async (preset) => {
      const project = await greenProject(preset);
      const before = snapshot(project.dir);
      const ran = await project.kit(kit, 'init', '--yes', '--preset', preset);
      expect(ran, ran.stderr).toMatchObject({ code: 0, stderr: '' });
      expect(ran.stdout).not.toContain(LINE);
      await expectGreen(project, 'after init');
      const updated = await project.kit(next, 'update', '--yes');
      expect(updated, updated.stderr).toMatchObject({ code: 0, stderr: '' });
      await expectGreen(project, 'after update');
      const removed = await project.kit(next, 'uninstall', '--yes', '--json');
      expect(uninstallReportOf(removed.stdout).kept).toEqual([]);
      expect(changesBetween(before, snapshot(project.dir)).changed).toEqual([]);
      expect(snapshot(project.dir).has(IGNORE)).toBe(false);
      await expectGreen(project, 'after uninstall');
    },
  );

  it("keep the project's own .prettierignore lines around the kit's block, until uninstall takes it out", async () => {
    const project = await greenProject('own ignore', { [IGNORE]: 'dist/\n' });
    expect((await project.kit(kit, 'init', '--yes')).code).toBe(0);
    expect(readText(project.dir, IGNORE)).toMatch(/^dist\/\n[^]*:begin kit-files\n/u);
    await expectGreen(project, 'after init');
    expect((await project.kit(kit, 'uninstall', '--yes')).code).toBe(0);
    expect(readText(project.dir, IGNORE)).toBe('dist/\n');
  });

  it.each([
    ['read types', typedConfig, 'was not found by the project service'],
    ['forbid disable comments', commentsConfig, 'eslint-comments/no-unlimited-disable'],
  ])(
    'with rules that %s, get the line that keeps ESLint green, from init and from update',
    async (name, config, reported) => {
      const project = await greenProject(name, { [CONFIG]: config() });
      expect((await project.kit(kit, 'init', '--yes')).stdout).toContain(`Add to ${CONFIG}: ${LINE}`);
      expect((await lint(project)).stdout).toContain(reported);
      expect((await project.kit(next, 'update', '--yes')).stdout).toContain(`Add to ${CONFIG}: ${LINE}`);
      writeFiles(project.dir, { [CONFIG]: config(LINE) });
      expect((await tool(project, PRETTIER, '--write', CONFIG)).code).toBe(0);
      await expectGreen(project, 'with the line');
    },
  );
});
