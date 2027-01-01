import type { Brand } from '../core/brand.js';
import { LINTERS } from '../core/lint-configs.js';
import { textAt } from './project-files.js';
import type { Planned } from './run.js';

// ESLint 8 skips folders such as `.claude/` by itself where its config is an `.eslintrc` file.
const FLAT_CONFIGS = LINTERS.flatMap(({ configs }) => configs).filter((file) =>
  file.startsWith('eslint.config.'),
);
const MAY_READ_TYPES = /\bprojectService\b|\bproject["']?\s*:|TypeChecked\b/;
const MAY_FORBID_COMMENT = /\bunicorn\b|eslint-comments\b|\bnoInlineConfig\b/;
const SKIPS_CLAUDE = /\.claude(?:\/hooks)?(?:\/\*{0,2})?(?:\/\*)?["']/;

/**
 * A Next step that names the line to add where the project's ESLint config may report the hooks though each turns
 * ESLint off: its rules may read types, which stops ESLint at a file no tsconfig.json lists, or forbid such a comment.
 * None once the config names the hook folder or `.claude`.
 */
export function hookIgnoreSteps(rootReal: string, planned: Pick<Planned, 'tree'>, brand: Brand): string[] {
  const folder = `${brand.hookDir}/`;
  if (![...planned.tree.keys()].some((file) => file.startsWith(folder))) return [];
  for (const file of FLAT_CONFIGS) {
    const text = textAt(rootReal, file);
    if (text === undefined) continue;
    if (text.includes(brand.hookDir) || SKIPS_CLAUDE.test(text)) return [];
    if (!MAY_READ_TYPES.test(text) && !MAY_FORBID_COMMENT.test(text)) return [];
    const why = 'Your ESLint rules may read types or forbid disable comments, and so report the hooks.';
    return [`${why} Add to ${file}: { ignores: ['${folder}'] }`];
  }
  return [];
}
