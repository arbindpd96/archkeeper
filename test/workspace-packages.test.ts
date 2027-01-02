import { realpathSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { projectView } from '../src/cli/project-view.js';
import { detectStack } from '../src/core/detect.js';
import { directDependencies } from '../src/core/direct-dependencies.js';
import { packageFiles } from '../src/core/workspace-packages.js';
import { packageJson, viewOf } from './command-roots.js';
import { canSymlink, tempDir, writeFiles } from './helpers.js';
import { processorTime, timeLimit } from './time-limit.js';

const WEB = packageJson(['lint'], {
  dependencies: { react: '19.0.0' },
  devDependencies: { eslint: '9.0.0', vitest: '4.0.0', typescript: '5.0.0' },
});
const BELOW = {
  'packages/web/package.json': WEB,
  'packages/api/package.json': '{}',
  'docs/package.json': '{}',
};
const ROOT = packageJson(['test'], { workspaces: ['packages/*'] });

function below(files: Readonly<Record<string, string>>): string[] {
  const view = viewOf(files);
  return packageFiles(view, view.list(''));
}

describe('the packages of a workspace', () => {
  it.each<[string, Record<string, string>, string[]]>([
    ['workspaces', { 'package.json': ROOT }, ['packages/api', 'packages/web']],
    [
      'workspaces with a list of packages',
      { 'package.json': JSON.stringify({ workspaces: { packages: ['./docs/'] } }) },
      ['docs'],
    ],
    [
      'pnpm-workspace.yaml',
      {
        'package.json': '{}',
        'pnpm-workspace.yaml':
          "catalog:\n  - x\npackages:\n  # all\n  - 'packages/*'\n\n  - docs # pages\nother:\n  - packages\n",
      },
      ['packages/api', 'packages/web', 'docs'],
    ],
    [
      'patterns we do not follow',
      {
        'package.json': JSON.stringify({
          workspaces: ['!docs', 'packages/**', '../x', 'packages/../docs', '*', '/docs'],
        }),
      },
      [],
    ],
    [
      'a list that leaves one out',
      { 'package.json': JSON.stringify({ workspaces: ['packages/*', 'docs', '!packages/web', '!docs'] }) },
      ['packages/api'],
    ],
    ['no workspace', { 'package.json': '{}' }, []],
  ])('come from %s', (_name, root, folders) => {
    expect(below({ ...BELOW, ...root })).toEqual(folders.map((folder) => `${folder}/package.json`));
  });

  it('are left out where the project view would refuse the folder', () => {
    const dir = tempDir();
    writeFiles(dir, {
      'package.json': JSON.stringify({
        workspaces: ['packages/*', 'packages/@scope/*', 'linked/*', 'linked/a'],
      }),
      'packages/@scope/a/package.json': '{}',
      'packages/a+b/package.json': '{}',
      'packages/web/package.json': '{}',
    });
    const outside = tempDir();
    writeFiles(outside, { 'a/package.json': WEB });
    if (canSymlink()) symlinkSync(outside, path.join(dir, 'linked'));
    const view = projectView(realpathSync.native(dir));
    expect(packageFiles(view, view.list(''))).toEqual(['packages/web/package.json']);
    expect(detectStack(view).frameworks).toEqual([]);
  });

  it('are at most 50', () => {
    const many = Object.fromEntries(
      Array.from({ length: 80 }, (_, index) => [`packages/p${String(index)}/package.json`, '{}']),
    );
    expect(below({ ...many, 'package.json': ROOT })).toHaveLength(50);
  });

  it('give their frameworks, and neither their tools nor their scripts', () => {
    const view = viewOf({ ...BELOW, 'package.json': ROOT });
    const { frameworks, tools, commands, languages } = detectStack(view);
    expect(frameworks).toEqual(['react']);
    expect(Object.values(tools).flat()).toEqual([]);
    expect(commands.map(({ command }) => command)).toEqual(['npm run test']);
    expect(languages).toEqual(['javascript']);
    expect([...directDependencies(view).ts]).toEqual(['react']);
  });

  it('get a warning with their own path when one does not parse', () => {
    const view = viewOf({ 'package.json': ROOT, 'packages/web/package.json': '{' });
    expect(detectStack(view).warnings.map(({ file }) => file)).toEqual(['packages/web/package.json']);
  });

  it('are found in linear time', () => {
    const texts = [`packages:\n${'  - a\n'.repeat(100_000)}`, `packages:\n  - ${'a/'.repeat(200_000)}*`];
    const started = processorTime();
    for (const text of texts) below({ 'pnpm-workspace.yaml': text });
    expect(processorTime() - started).toBeLessThan(timeLimit(1_000));
  });
});
