import comments from '@eslint-community/eslint-plugin-eslint-comments/configs';
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import { defineConfig } from 'eslint/config';
import jsdoc from 'eslint-plugin-jsdoc';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const readability = {
  complexity: ['error', 10],
  'max-depth': ['error', 3],
  'max-lines': ['error', { max: 300, skipBlankLines: true, skipComments: true }],
  'max-lines-per-function': ['error', { max: 50, skipBlankLines: true, skipComments: true }],
  'max-nested-callbacks': ['error', 3],
  'max-params': ['error', 4],
  'no-console': 'error',
  'no-else-return': 'error',
  eqeqeq: ['error', 'always'],
  'object-shorthand': 'error',
  'prefer-const': 'error',
};

const commentPolicy = {
  'no-inline-comments': ['error', { ignorePattern: 'archkeeper:' }],
  // A function inside an exported object needs no summary: the object's own or its type's says it already.
  'jsdoc/require-jsdoc': [
    'error',
    {
      publicOnly: { ancestorsOnly: true },
      require: { ClassDeclaration: true, FunctionDeclaration: true },
      contexts: [
        ':not(Property) > ArrowFunctionExpression',
        ':not(Property, MethodDefinition) > FunctionExpression',
        'TSInterfaceDeclaration',
        'TSTypeAliasDeclaration',
        'TSEnumDeclaration',
      ],
      enableFixer: false,
    },
  ],
  'jsdoc/require-param': 'off',
  'jsdoc/require-returns': 'off',
  'jsdoc/require-yields': 'off',
  'jsdoc/require-throws': 'off',
  'jsdoc/informative-docs': 'error',
  'jsdoc/no-blank-blocks': 'error',
  'jsdoc/no-blank-block-descriptions': 'error',
  '@eslint-community/eslint-comments/require-description': 'error',
};

const CORE_IS_PURE =
  'src/core is pure (ADR-0011): return data or throw, and let src/cli own prompts, output and exit codes.';
const CORE_HAS_NO_IO =
  'src/core is pure (ADR-0011): take file contents and settings as parameters; src/cli owns the file system and the process.';
const IO_MODULES = ['node:process', 'process', 'node:fs', 'fs', 'node:fs/promises', 'fs/promises'];
const CORE_HAS_NO_COMPRESSION =
  'src/core is pure (ADR-0011): it hashes content; src/cli compresses and decompresses the blobs (ADR-0014).';
const CORE_RUNS_NOTHING =
  'src/core is pure (ADR-0011): it starts no process and opens no connection (ADR-0018); src/cli runs git.';
const PROCESS_AND_NETWORK_MODULES = [
  'child_process',
  'worker_threads',
  'net',
  'http',
  'https',
  'http2',
  'dgram',
];
const HOOKS_ARE_STANDALONE =
  'Hooks are self-contained bundles (ADR-0011): import only node: built-ins and ./runtime/.';
const RUNTIME_HAS_NO_PACKAGES = 'The hook runtime imports no npm package (ADR-0011): use node: built-ins.';
const SYSTEM_STANDS_ALONE =
  'src/system goes into the hook bundles (ADR-0011): import only node: built-ins and its own files.';
const HOOKS_STAY_OFFLINE = 'Hooks never touch the network (ADR-0018): no network module and no fetch.';
const NETWORK_MODULES = ['net', 'http', 'https', 'http2', 'tls', 'dgram', 'dns'].flatMap((name) => [
  `node:${name}`,
  name,
]);
const offlinePaths = NETWORK_MODULES.map((name) => ({ name, message: HOOKS_STAY_OFFLINE }));

/** Layer boundaries from ADR-0011; test/layer-boundaries.test.ts proves each one with a fixture. */
const layerBoundaries = [
  {
    files: ['src/core/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            ...IO_MODULES.map((name) => ({ name, message: CORE_HAS_NO_IO })),
            ...['node:zlib', 'zlib'].map((name) => ({ name, message: CORE_HAS_NO_COMPRESSION })),
            ...PROCESS_AND_NETWORK_MODULES.flatMap((name) =>
              [`node:${name}`, name].map((spelling) => ({ name: spelling, message: CORE_RUNS_NOTHING })),
            ),
            { name: 'node:console', message: CORE_IS_PURE },
            { name: 'console', message: CORE_IS_PURE },
          ],
          patterns: [
            { group: ['**/cli', '**/cli/**'], message: CORE_IS_PURE },
            { group: ['**/system', '**/system/**'], message: CORE_HAS_NO_IO },
            { group: ['commander', 'commander/**', '@clack/**'], message: CORE_IS_PURE },
          ],
        },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'process', property: 'exit', message: CORE_IS_PURE },
        { object: 'globalThis', property: 'console', message: CORE_IS_PURE },
        { object: 'globalThis', property: 'process', message: CORE_HAS_NO_IO },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "MemberExpression[property.name='exit'][object.property.name='process']",
          message: CORE_IS_PURE,
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'console', message: CORE_IS_PURE },
        { name: 'process', message: CORE_HAS_NO_IO },
      ],
    },
  },
  {
    files: ['src/hooks/**/*.ts'],
    ignores: ['src/hooks/runtime/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: offlinePaths,
          patterns: [{ regex: String.raw`^(?!node:|\./runtime/)`, message: HOOKS_ARE_STANDALONE }],
        },
      ],
    },
  },
  {
    files: ['src/hooks/runtime/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: offlinePaths,
          patterns: [{ regex: String.raw`^(?![./]|node:)`, message: RUNTIME_HAS_NO_PACKAGES }],
        },
      ],
    },
  },
  {
    files: ['src/system/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: offlinePaths,
          patterns: [{ regex: String.raw`^(?!\./|node:)`, message: SYSTEM_STANDS_ALONE }],
        },
      ],
    },
  },
  {
    files: ['src/hooks/**/*.ts', 'src/system/**/*.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        ...['fetch', 'WebSocket', 'XMLHttpRequest', 'EventSource'].map((name) => ({
          name,
          message: HOOKS_STAY_OFFLINE,
        })),
      ],
    },
  },
];

export default defineConfig(
  {
    ignores: [
      '**/node_modules/',
      '**/dist/',
      '**/coverage/',
      'plugin/',
      '**/fixtures/',
      'examples/',
      '.claude/worktrees/',
      '.claude/hooks/archkeeper/',
    ],
  },
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  comments.recommended,
  jsdoc.configs['flat/recommended-typescript-error'],
  {
    languageOptions: {
      globals: globals.node,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      ...readability,
      ...commentPolicy,
      // An invisible character in a string reads like none, and an editor may drop it; write it as an escape.
      'no-irregular-whitespace': ['error', { skipStrings: false }],
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      // A constant keeps its written type, such as ReadonlySet, so a change in the helper that builds it shows up there.
      '@typescript-eslint/no-unnecessary-type-annotations': 'off',
    },
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    extends: [tseslint.configs.disableTypeChecked],
    rules: { '@typescript-eslint/explicit-module-boundary-types': 'off' },
  },
  {
    files: ['**/*.test.ts', 'test/**/*.ts'],
    rules: {
      'max-lines-per-function': 'off',
      'max-nested-callbacks': ['error', 4],
      'jsdoc/require-jsdoc': 'off',
    },
  },
  ...layerBoundaries,
  prettier,
  // After eslint-config-prettier, which turns curly off: a body that spans lines gets braces (7977805).
  { rules: { curly: ['error', 'multi-line'] } },
);
