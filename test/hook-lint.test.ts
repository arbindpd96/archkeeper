import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import js from '@eslint/js';
import { ESLint, type Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT, tempDir } from './helpers.js';

const HOOKS = path.join(REPO_ROOT, 'dist/hooks');
const BUNDLES = readdirSync(HOOKS).filter((file) => file.endsWith('.mjs'));
const PROJECTS: readonly (readonly [name: string, config: Linter.Config])[] = [
  ['no rules', {}],
  ['the recommended rules', js.configs.recommended],
  ['every rule', js.configs.all],
];

/** ESLint as a project with only `config` runs it, reporting each comment that has no effect as an error. */
function projectLint(config: Linter.Config): ESLint {
  const linterOptions = {
    reportUnusedDisableDirectives: 'error',
    reportUnusedInlineConfigs: 'error',
  } as const;
  return new ESLint({
    cwd: tempDir(),
    overrideConfigFile: true,
    baseConfig: [config, { linterOptions }],
    fix: true,
  });
}

// ESLint reports a disable comment that hides nothing, and its --fix deletes one, so the build has every hook break a
// rule first; without that a project with few rules would turn red, or change the hooks.
describe("a project's own ESLint and the hooks init writes there", () => {
  it.each(PROJECTS)('reports and fixes nothing in any hook with %s', async (_name, config) => {
    expect(BUNDLES.length).toBeGreaterThan(0);
    const eslint = projectLint(config);
    for (const file of BUNDLES) {
      const code = readFileSync(path.join(HOOKS, file), 'utf8');
      const [result] = await eslint.lintText(code, { filePath: file });
      expect(result?.messages, file).toEqual([]);
      expect(result?.output, file).toBeUndefined();
    }
  });

  it('would report the hooks without their first two lines', async () => {
    const code = readFileSync(path.join(HOOKS, 'guard-bash.mjs'), 'utf8');
    const bare = code.split('\n').slice(2).join('\n');
    const [result] = await projectLint(js.configs.recommended).lintText(bare, { filePath: 'guard-bash.mjs' });
    expect(result?.errorCount).toBeGreaterThan(0);
  });
});
