import { describe, expect, it } from 'vitest';
import { typedLintSteps } from '../src/cli/typed-lint.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { runInit, runUpdate } from './init-helpers.js';
import { project, TS } from './lint-helpers.js';
import { edit } from './update-helpers.js';

const HOOKS = `${TEST_BRAND.hookDir}/`;
const FLAT = `Add to eslint.config.js: { ignores: ['${HOOKS}'] }`;
const TYPED = 'export default [{ languageOptions: { parserOptions: { projectService: true } } }];\n';
const tree = new Map([[`${HOOKS}guard-bash.mjs`, []]]);

function stepsFor(file: string, text: string): string[] {
  return typedLintSteps(project({ [file]: text }), { tree }, TEST_BRAND);
}

describe('a project whose ESLint config reads types', () => {
  it.each([
    ['eslint.config.js', TYPED],
    ['eslint.config.js', "parserOptions: { project: './tsconfig.json' }"],
    ['eslint.config.js', '...tseslint.configs.recommendedTypeChecked,'],
  ])('gets the line for %s with %s', (file, text) => {
    expect(stepsFor(file, text)).toEqual([expect.stringContaining(FLAT)]);
  });

  it.each([
    ['.eslintrc.json', '{ "parserOptions": { "project": true } }'],
    ['.eslintrc.yml', 'extends: plugin:@typescript-eslint/recommended-type-checked'],
    ['.eslintrc.cjs', "extends: ['plugin:@typescript-eslint/recommended-requiring-type-checking']"],
  ])('gets the line in the older form for %s', (file, text) => {
    expect(stepsFor(file, text)).toEqual([
      expect.stringContaining(`Add to ${file}: ignorePatterns: ['${HOOKS}']`),
    ]);
  });

  it.each([
    ['no types', 'export default [js.configs.recommended];'],
    ['the hook folder ignored', `${TYPED}// { ignores: ['${HOOKS}'] }`],
    ['.claude ignored', `${TYPED}globalIgnores(['.claude/**']);`],
  ])('gets no line with %s', (_name, text) => {
    expect(stepsFor('eslint.config.js', text)).toEqual([]);
  });

  it('gets no line where the kit writes no hook or ESLint has no config', () => {
    const dir = project({ 'eslint.config.js': TYPED });
    expect(typedLintSteps(dir, { tree: new Map() }, TEST_BRAND)).toEqual([]);
    expect(typedLintSteps(project(TS), { tree }, TEST_BRAND)).toEqual([]);
  });

  it('reads it in the Next steps of init and of an update that changes something', async () => {
    const dir = project({ ...TS, 'eslint.config.js': TYPED });
    expect((await runInit(dir, ['--yes'])).stdout).toContain(FLAT);
    edit(dir, '.gitignore', () => '');
    expect((await runUpdate(dir, ['--yes', '--restore', '.gitignore'])).stdout).toContain(FLAT);
  });
});
