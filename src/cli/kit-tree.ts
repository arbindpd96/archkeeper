import { realpathSync } from 'node:fs';
import path from 'node:path';
import { withoutImportedBlocks, withoutRefusedImports } from '../core/import-blocks.js';
import type { Lock } from '../core/lock.js';
import type { SkillSource } from '../core/config-schema.js';
import type { KitModule } from '../core/loader.js';
import { render, type RenderContext, type RenderTree } from '../core/render.js';
import { deliveredTree, skillValues } from '../core/skill-delivery.js';
import { type InitRun, textAt } from './init-run.js';
import { lstatOrUndefined } from './project-files.js';

// A memory file such as .claude/CLAUDE.md is read only in a real folder: one linked elsewhere, as in a dotfiles
// setup, is never read through, and the kit then keeps its own import block.
function memoryText(rootReal: string, file: string): string | undefined {
  const folder = path.dirname(path.join(rootReal, ...file.split('/')));
  if (folder !== rootReal && lstatOrUndefined(folder)?.isDirectory() !== true) return undefined;
  return textAt(rootReal, file);
}

function realRelative(rootReal: string, file: string): string | undefined {
  try {
    return path.relative(rootReal, realpathSync.native(path.join(rootReal, ...file.split('/'))));
  } catch {
    return undefined;
  }
}

// Claude Code follows a link, so AGENTS.md linked to .env or to a file elsewhere would load it in every session
// with no Read deny rule applying: the kit imports through no link, as it writes through none, and a link it cannot
// resolve counts as outside. A CLAUDE.md linked to AGENTS.md loads it already; the import would be AGENTS.md's own.
function importRefusal(rootReal: string, target: string, file: string): string | undefined {
  const stats = lstatOrUndefined(path.join(rootReal, ...target.split('/')));
  if (stats === undefined) return undefined;
  const fix = `make ${target} a regular file in the project to have it imported`;
  const real = realRelative(rootReal, target);
  if (real === undefined || real === '..' || real.startsWith(`..${path.sep}`) || path.isAbsolute(real)) {
    return `${target} resolves outside the project (${fix})`;
  }
  if (stats.isSymbolicLink()) return `${target} is a link (${fix})`;
  return realRelative(rootReal, file) === real
    ? `${file} is a link to ${target}, which it loads already`
    : undefined;
}

/**
 * The lock without the files the tree no longer holds that are, through a link in the project, the same file as one
 * it does, such as in `.agents/skills` linked to `.claude/skills`: taking such a file out would take the other, whose
 * own lock entry stands for both.
 */
export function withoutLinkedCopies<T extends Lock | undefined>(
  rootReal: string,
  tree: RenderTree,
  lock: T,
): T {
  const gone = [...(lock?.files.keys() ?? [])].filter((file) => !tree.has(file));
  if (lock === undefined || gone.length === 0) return lock;
  const kept = new Set([...tree.keys()].map((file) => realRelative(rootReal, file)));
  const isCopy = (file: string): boolean => {
    const real = realRelative(rootReal, file);
    return !tree.has(file) && real !== undefined && kept.has(real);
  };
  return { ...lock, files: new Map([...lock.files].filter(([file]) => !isCopy(file))) };
}

/**
 * The rendered tree a command writes: the kit's import blocks left out where the user's own memory files already
 * make the import, or where the imported file is a link or resolves outside the project, with a warning for each.
 */
function treeToWrite(run: Pick<InitRun, 'rootReal' | 'brand' | 'asking'>, rendered: RenderTree): RenderTree {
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

/** What init and update write for a project: the modules rendered, without the skills where the plugin brings them. */
export function projectTree(
  run: Pick<InitRun, 'rootReal' | 'brand' | 'asking'>,
  kits: readonly KitModule[],
  context: RenderContext,
  skills: SkillSource,
): RenderTree {
  const values = { ...context.values, ...skillValues(skills, run.brand) };
  return treeToWrite(run, deliveredTree(render(kits, { ...context, values }, run.brand), skills));
}
