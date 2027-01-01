import { BRAND, type Brand } from './brand.js';
import { type LeftFile, type LegacyMigration, migrateLegacy } from './legacy.js';
import { type Lock, lockFilePath } from './lock.js';
import { SETTINGS_FILE } from './manifest-schema.js';
import { type Plan, type PlanContext, planKeepingRegistered, stateHash } from './plan.js';
import type { Move, Ownership, PlanOp, Snapshot } from './plan-types.js';
import type { RenderTree } from './render-tree.js';
import type { Ignored } from './uninstall-ignore.js';

/** What update plans from: the rendered tree, the project as read, the lock as read, and what the kit could own. */
export interface UpdateInput {
  readonly tree: RenderTree;
  /** The project as read: every path the plan needs, a legacy install's paths and legacy sidecars included. */
  readonly snapshot: Snapshot;
  readonly lock: Lock | undefined;
  /** What the kit could own: `catalogOwnership` of every module of the catalog (ADR-0014). */
  readonly ownership: Ownership;
  /** Every file in a legacy state, hook or rules folder, while the project's state is under a legacy slug. */
  readonly legacyFiles?: readonly string[];
  /** The files the project holds that a kit `.gitignore` block names, which the plan keeps ignored. */
  readonly ignored?: Ignored;
}

/** An update plan, and the files a legacy install leaves where they are, for the report. */
export interface UpdatePlan extends Plan {
  readonly left: readonly LeftFile[];
}

interface Merged {
  readonly writes: Map<string, string | null>;
  readonly moves: Move[];
  readonly ops: PlanOp[];
}

function rewriteOp(path: string): PlanOp {
  const reason =
    path === SETTINGS_FILE
      ? 'runs each kit hook from the current hook folder, the user’s other changes to it kept'
      : 'takes the current marker prefix in place of the legacy one';
  return { kind: path === SETTINGS_FILE ? 'mergeJson' : 'replaceBlock', path, reason };
}

// A rewrite the plan leaves as it is still has to be written.
// A move only takes its source away when the plan itself writes or deletes the target, or the target is the lock.
function merged(plan: Plan, migration: LegacyMigration, brand: Brand): Merged {
  const writes = new Map(plan.writes);
  const ops = [...plan.ops];
  for (const [path, content] of migration.rewrites) {
    if (writes.has(path)) continue;
    writes.set(path, content);
    if (!migration.moves.some((move) => move.to === path)) ops.push(rewriteOp(path));
  }
  const moves: Move[] = [];
  for (const move of migration.moves) {
    const target = writes.get(move.to);
    if (target === undefined && move.to !== lockFilePath(brand)) {
      moves.push(move);
      ops.push({ kind: 'delete', path: move.from, reason: `moves byte for byte to ${move.to}` });
      continue;
    }
    if (target === null) writes.delete(move.to);
    writes.set(move.from, null);
    ops.push({ kind: 'delete', path: move.from, reason: `the kit's version of it is at ${move.to} now` });
  }
  return { writes, moves, ops };
}

// What each path held as read, before the migration; a path the snapshot holds no text of is the apply's to check.
function expectedOf(snapshot: Snapshot, plan: Plan, merge: Merged): Map<string, string | null> {
  const paths = [...merge.writes.keys(), ...merge.moves.flatMap((move) => [move.from, move.to])];
  return new Map(
    paths
      .filter((path) => snapshot.has(path) || plan.expected.has(path))
      .map((path) => [path, stateHash(snapshot.get(path))]),
  );
}

/**
 * Plans `update`, after moving a legacy install to the current names (ADR-0014).
 * What the kit no longer writes goes, unless the user changed it or a registration still runs it.
 */
export function planUpdate(input: UpdateInput, context: Omit<PlanContext, 'ownership'>): UpdatePlan {
  const brand = context.brand ?? BRAND;
  const { ownership, snapshot } = input;
  const migration = migrateLegacy({
    lock: input.lock,
    snapshot,
    files: input.legacyFiles ?? [],
    ownable: ownership.owns,
    brand,
  });
  const plan = planKeepingRegistered(input.tree, migration.snapshot, migration.lock, {
    ...context,
    ownership,
    ignored: input.ignored ?? new Map(),
  });
  const merge = merged(plan, migration, brand);
  return { ...plan, ...merge, expected: expectedOf(snapshot, plan, merge), left: migration.left };
}
