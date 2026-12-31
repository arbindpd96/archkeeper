import { describe, expect, it } from 'vitest';
import { hookIgnoreSteps } from '../src/cli/hook-ignore-step.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { runInit, runUpdate } from './init-helpers.js';
import { project, TS } from './lint-helpers.js';
import { edit } from './update-helpers.js';

const HOOKS = `${TEST_BRAND.hookDir}/`;
const LINE = `Add to eslint.config.js: { ignores: ['${HOOKS}'] }`;
const TYPED = 'export default [{ languageOptions: { parserOptions: { projectService: true } } }];\n';
const tree = new Map([[`${HOOKS}guard-bash.mjs`, []]]);

function stepsFor(file: string, text: string): string[] {
  return hookIgnoreSteps(project({ [file]: text }), { tree }, TEST_BRAND);
}

describe('a project whose ESLint config may report the hooks', () => {
  it.each([
    TYPED,
    "parserOptions: { project: './tsconfig.json' }",
    '...tseslint.configs.recommendedTypeChecked,',
    "import comments from '@eslint-community/eslint-plugin-eslint-comments/configs';",
    "import unicorn from 'eslint-plugin-unicorn';",
    'linterOptions: { noInlineConfig: true }',
  ])('gets the line for %s', (text) => {
    expect(stepsFor('eslint.config.js', text)).toEqual([expect.stringContaining(LINE)]);
  });

  it.each([
    ['nothing of the kind', 'eslint.config.js', 'export default [js.configs.recommended];'],
    ['the hook folder ignored', 'eslint.config.js', `${TYPED}// { ignores: ['${HOOKS}'] }`],
    ['.claude ignored', 'eslint.config.js', `${TYPED}globalIgnores(['.claude/**']);`],
    ['a config of ESLint 8', '.eslintrc.json', '{ "parserOptions": { "project": true } }'],
  ])('gets no line with %s', (_name, file, text) => {
    expect(stepsFor(file, text)).toEqual([]);
  });

  it('gets no line where the kit writes no hook or ESLint has no config', () => {
    const dir = project({ 'eslint.config.js': TYPED });
    expect(hookIgnoreSteps(dir, { tree: new Map() }, TEST_BRAND)).toEqual([]);
    expect(hookIgnoreSteps(project(TS), { tree }, TEST_BRAND)).toEqual([]);
  });

  it('reads it in the Next steps of init and of an update that changes something', async () => {
    const dir = project({ ...TS, 'eslint.config.js': TYPED });
    expect((await runInit(dir, ['--yes'])).stdout).toContain(LINE);
    edit(dir, '.gitignore', () => '');
    expect((await runUpdate(dir, ['--yes', '--restore', '.gitignore'])).stdout).toContain(LINE);
  });
});
