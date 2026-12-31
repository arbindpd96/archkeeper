import type { Brand } from '../core/brand.js';
import { LINTERS } from '../core/lint-configs.js';
import { type Planned, textAt } from './init-run.js';

const ESLINT_CONFIGS = LINTERS.find(({ name }) => name === 'ESLint')?.configs ?? [];
// `projectService`, `parserOptions.project` or a type-checked preset, by its name in either config format.
const READS_TYPES =
  /\bprojectService\b|\bproject["']?\s*:|TypeChecked\b|-type-checked\b|-requiring-type-checking\b/;
const SKIPS_CLAUDE = /\.claude(?:\/hooks)?(?:\/\*{0,2})?(?:\/\*)?["']/;

/**
 * A Next step that names the line to add where the project's ESLint config reads types: ESLint then stops at a file
 * no tsconfig.json lists, such as a hook of the kit, before it reads the comment that turns it off there. None once
 * the config names the hook folder or `.claude`.
 */
export function typedLintSteps(rootReal: string, planned: Pick<Planned, 'tree'>, brand: Brand): string[] {
  const folder = `${brand.hookDir}/`;
  if (![...planned.tree.keys()].some((file) => file.startsWith(folder))) return [];
  for (const file of ESLINT_CONFIGS) {
    const text = textAt(rootReal, file);
    if (text === undefined) continue;
    if (!READS_TYPES.test(text) || text.includes(brand.hookDir) || SKIPS_CLAUDE.test(text)) return [];
    const line = file.startsWith('.eslintrc')
      ? `ignorePatterns: ['${folder}']`
      : `{ ignores: ['${folder}'] }`;
    return [`Your ESLint rules read types, and no tsconfig.json lists the hooks. Add to ${file}: ${line}`];
  }
  return [];
}
