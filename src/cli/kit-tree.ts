import path from 'node:path';
import type { Brand } from '../core/brand.js';
import { withoutImportedBlocks, withoutRefusedImports } from '../core/import-blocks.js';
import type { Lock } from '../core/lock.js';
import type { SkillSource } from '../core/config-schema.js';
import type { KitModule } from '../core/loader.js';
import { render, type RenderContext, type RenderTree } from '../core/render.js';
import { deliveredTree, skillValues } from '../core/skill-delivery.js';
import { isInside, realOrUndefined } from '../system/project.js';
import { lstatOrUndefined, textAt } from './project-files.js';
import type { Run } from './run.js';

// A memory file in a folder linked elsewhere, as in a dotfiles setup, is never read through.
// The kit then keeps its own import block.
function memoryText(rootReal: string, file: string): string | undefined {
  const folder = path.dirname(path.join(rootReal, file));
  if (folder !== rootReal && lstatOrUndefined(folder)?.isDirectory() !== true) return undefined;
  return textAt(rootReal, file);
}

function realPathOf(rootReal: string, file: string): string | undefined {
  return realOrUndefined(path.join(rootReal, file));
}

// Claude Code follows a link, so an AGENTS.md linked to .env would load it in every session, past every deny rule.
// So the kit imports through no link, and one it cannot resolve counts as outside.
// A CLAUDE.md linked to AGENTS.md loads it already, and the import would stand in AGENTS.md itself.
function importRefusal(rootReal: string, target: string, file: string): string | undefined {
  const stats = lstatOrUndefined(path.join(rootReal, target));
  if (stats === undefined) return undefined;
  const fix = `make ${target} a regular file in the project to have it imported`;
  const real = realPathOf(rootReal, target);
  if (real === undefined || !isInside(rootReal, real)) {
    return `${target} resolves outside the project (${fix})`;
  }
  if (stats.isSymbolicLink()) return `${target} is a link (${fix})`;
  return realPathOf(rootReal, file) === real
    ? `${file} is a link to ${target}, which it loads already`
    : undefined;
}

/**
 * The lock without files the tree dropped that are, through a link, the same file as one it still holds.
 * With `.agents/skills` linked to `.claude/skills`, taking one out would take the other too.
 */
export function withoutLinkedCopies<T extends Lock | undefined>(
  rootReal: string,
  tree: RenderTree,
  lock: T,
): T {
  const gone = [...(lock?.files.keys() ?? [])].filter((file) => !tree.has(file));
  if (lock === undefined || gone.length === 0) return lock;
  const kept = new Set([...tree.keys()].map((file) => realPathOf(rootReal, file)));
  const isCopy = (file: string): boolean => {
    const real = realPathOf(rootReal, file);
    return !tree.has(file) && real !== undefined && kept.has(real);
  };
  return { ...lock, files: new Map([...lock.files].filter(([file]) => !isCopy(file))) };
}

/**
 * The rendered tree a command writes, without import blocks the user's own memory files make unneeded.
 * An import that would lead through a link or out of the project is left out with a warning.
 */
export function treeToWrite(
  run: Pick<Run, 'rootReal' | 'brand' | 'asking'>,
  rendered: RenderTree,
): RenderTree {
  const read = (file: string): string | undefined => memoryText(run.rootReal, file);
  const imported = withoutImportedBlocks(rendered, read, run.brand);
  const { tree, refused } = withoutRefusedImports(imported, (target, file) =>
    importRefusal(run.rootReal, target, file),
  );
  for (const { file, target, reason } of refused) {
    run.asking.report.warn(`${file}: the kit leaves out its @${target} import, since ${reason}`);
  }
  return tree;
}

/** The modules rendered for a project that takes the skills from `skills`: without them where the plugin brings them. */
export function renderedTree(
  kits: readonly KitModule[],
  context: RenderContext,
  skills: SkillSource,
  brand: Brand,
): RenderTree {
  const values = { ...context.values, ...skillValues(skills, brand) };
  return deliveredTree(render(kits, { ...context, values }, brand), skills);
}
