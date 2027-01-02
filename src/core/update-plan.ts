import type { Lock } from './lock.js';
import { type Plan, type PlanContext, planKeepingRegistered } from './plan.js';
import type { Ownership, Snapshot } from './plan-types.js';
import type { RenderTree } from './render-tree.js';
import type { Ignored } from './uninstall-ignore.js';

/** What update plans from: the rendered tree, the project as read, the lock as read, and what the kit could own. */
export interface UpdateInput {
  readonly tree: RenderTree;
  /** The project as read: every path the plan needs. */
  readonly snapshot: Snapshot;
  readonly lock: Lock | undefined;
  /** What the kit could own: `catalogOwnership` of every module of the catalog (ADR-0014). */
  readonly ownership: Ownership;
  /** The files the project holds that a kit `.gitignore` block names, which the plan keeps ignored. */
  readonly ignored?: Ignored;
}

/**
 * Plans `update` (ADR-0014).
 * What the kit no longer writes goes, unless the user changed it or a registration still runs it.
 */
export function planUpdate(input: UpdateInput, context: Omit<PlanContext, 'ownership'>): Plan {
  const { tree, snapshot, lock, ownership, ignored = new Map() } = input;
  return planKeepingRegistered(tree, snapshot, lock, { ...context, ownership, ignored });
}
