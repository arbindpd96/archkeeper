import type { Lock } from './lock.js';
import type { PlanOp } from './plan-types.js';
import type { RenderTree } from './render-tree.js';
import { FORMER_SLASH, SLASH } from './slash-names.js';

const SKILL_PATH = /^(\.(?:claude|agents)\/skills\/)([^/]+)(\/SKILL\.md)$/;
const NAMES: ReadonlySet<string> = new Set(Object.values(SLASH));

/** A command or skill of the user's own that has the name of one of the kit's short slash commands. */
export interface SlashClash {
  readonly name: string;
  /** The user's file. */
  readonly file: string;
  /** Where the kit writes its skill of that name. */
  readonly kitFile: string;
  /** Whether the kit wrote its skill there before, so that it stays and Claude Code has both. */
  readonly hasBoth: boolean;
  /** What the kit calls its command here instead; undefined when it has none, or both. */
  readonly instead?: string;
}

/** The short slash command of a skill path, or undefined for any other path. */
export function slashNameAt(file: string): string | undefined {
  const name = SKILL_PATH.exec(file)?.[2];
  return name !== undefined && NAMES.has(name) ? name : undefined;
}

/** Where the kit writes a skill now that it wrote at this path before 0.4.0; undefined for any other path. */
export function renamedSkill(file: string): string | undefined {
  const [, folder = '', name = '', rest = ''] = SKILL_PATH.exec(file) ?? [];
  const now = FORMER_SLASH.get(name);
  return now === undefined ? undefined : `${folder}${now}${rest}`;
}

/** The lock with the removal of each skill the user deleted under its old name, so none comes back under its new one. */
export function withRenamedRemovals<T extends Lock | undefined>(
  lock: T,
  isThere: (file: string) => boolean,
): T {
  if (lock === undefined) return lock;
  const removed = new Set(
    lock.removed
      .filter(({ blockId, key }) => blockId === undefined && key === undefined)
      .map((one) => one.path),
  );
  const missing = [...lock.files].filter(([file, { base }]) => base !== null && !isThere(file));
  const added = [...removed, ...missing.map(([file]) => file)]
    .map(renamedSkill)
    .filter((file) => file !== undefined)
    .filter((file) => !lock.files.has(file) && !removed.has(file));
  if (added.length === 0) return lock;
  return { ...lock, removed: [...lock.removed, ...[...new Set(added)].map((path) => ({ path }))] };
}

/** Each old slash command whose skill a plan deletes for the one with the new name, as `/<old> to /<new>`. */
export function renamedCommands(ops: readonly PlanOp[], tree: RenderTree): string[] {
  const renamed = ops.flatMap(({ kind, path }) => {
    const now = kind === 'delete' ? renamedSkill(path) : undefined;
    if (now === undefined || !tree.has(now)) return [];
    return [`/${SKILL_PATH.exec(path)?.[2] ?? ''} to /${slashNameAt(now) ?? ''}`];
  });
  return [...new Set(renamed)];
}
