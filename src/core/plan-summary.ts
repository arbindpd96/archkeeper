import { BRAND, type Brand } from './brand.js';
import type { Plan } from './plan.js';
import type { OpKind, PlanOp } from './plan-types.js';
import { sidecarPath } from './sidecar.js';
import { compareText } from './text.js';

/** The groups of a plan's paths, in the order a plan lists them. */
export const PLAN_GROUPS = ['create', 'modify', 'conflict', 'skip'] as const;

/** How a path fares in a plan: created, modified, in conflict with the kit's version, or left as it is. */
export type PlanGroup = (typeof PLAN_GROUPS)[number];

/** One project path of a plan with its group and its operations. */
export interface PathSummary {
  readonly path: string;
  readonly group: PlanGroup;
  readonly ops: readonly PlanOp[];
}

/** What summarizing reads of a plan: its operations, writes and expected hashes, so uninstall's plan fits too. */
export type Summarized = Pick<Plan, 'ops' | 'writes' | 'expected'>;

function groupOf(plan: Summarized, path: string, ops: readonly PlanOp[]): PlanGroup {
  if (ops.some((op) => op.kind === 'sidecar' || op.kind === 'conflict')) return 'conflict';
  if (!plan.writes.has(path)) return 'skip';
  return plan.expected.get(path) === null ? 'create' : 'modify';
}

/** What a plan does to one path: `both` holds the user's changes and the kit's, `beside` gets a sidecar. */
export type Fate = 'new' | 'changed' | 'both' | 'gone' | 'conflict' | 'beside' | 'same';

/** The fate of a path, which each reader has words for. A planner that deletes a file says so without an entry. */
export function fateOf({ group, ops }: PathSummary): Fate {
  const has = (kind: OpKind): boolean => ops.some((op) => op.kind === kind);
  if (group === 'conflict') return has('conflict') ? 'conflict' : 'beside';
  if (group === 'skip') return 'same';
  if (group === 'create') return 'new';
  if (ops.some((op) => op.kind === 'delete' && op.entry === undefined)) return 'gone';
  return has('merge') ? 'both' : 'changed';
}

/** The sidecars a plan leaves waiting for review, sorted; those of earlier runs count too (ADR-0014). */
export function pendingSidecars(
  plan: Pick<Plan, 'ops' | 'lock'>,
  brand: Pick<Brand, 'sidecarSuffix'> = BRAND,
): string[] {
  const written = plan.ops.filter((op) => op.kind === 'sidecar').map((op) => op.path);
  const files = [...plan.lock.files].filter(([, entry]) => entry.pending !== undefined).map(([path]) => path);
  const blocks = [...plan.lock.blocks]
    .filter(([, entries]) => [...entries.values()].some((entry) => entry.pending !== undefined))
    .map(([path]) => path);
  const paths = new Set([...written, ...files, ...blocks]);
  return [...paths].sort(compareText).map((path) => sidecarPath(path, brand));
}

/** A plan's operations by project path, in the order of the groups and then of the paths. */
export function summarizePlan(plan: Summarized): PathSummary[] {
  const byPath = new Map<string, PlanOp[]>();
  for (const op of plan.ops) byPath.set(op.path, [...(byPath.get(op.path) ?? []), op]);
  const summaries = [...byPath].map(([path, ops]) => ({ path, group: groupOf(plan, path, ops), ops }));
  const rank = (group: PlanGroup): number => PLAN_GROUPS.indexOf(group);
  return summaries.sort(
    (left, right) => rank(left.group) - rank(right.group) || compareText(left.path, right.path),
  );
}

/** One row of init's short plan: a path, a group's files at the project root, or the count of files in a folder. */
export type PlanRow =
  | { readonly kind: 'path'; readonly summary: PathSummary }
  | { readonly kind: 'root'; readonly group: PlanGroup; readonly names: readonly string[] }
  | { readonly kind: 'folder'; readonly group: PlanGroup; readonly folder: string; readonly count: number };

const CONDENSED_GROUPS: readonly PlanGroup[] = ['create', 'skip'];

function topFolder(path: string): string {
  const slash = path.indexOf('/');
  return slash === -1 ? '' : path.slice(0, slash);
}

function rowForFolder(group: PlanGroup, folder: string, summaries: readonly PathSummary[]): PlanRow {
  if (folder === '') return { kind: 'root', group, names: summaries.map((summary) => summary.path) };
  const [first, ...others] = summaries;
  if (first !== undefined && others.length === 0) return { kind: 'path', summary: first };
  return { kind: 'folder', group, folder, count: summaries.length };
}

/** A group's paths in short: the files at the project root by name, then a count per top-level folder. */
export function rowsByFolder(group: PlanGroup, summaries: readonly PathSummary[]): PlanRow[] {
  const byFolder = new Map<string, PathSummary[]>();
  for (const summary of summaries) {
    const folder = topFolder(summary.path);
    byFolder.set(folder, [...(byFolder.get(folder) ?? []), summary]);
  }
  return [...byFolder]
    .sort(([left], [right]) => compareText(left, right))
    .map(([folder, inFolder]) => rowForFolder(group, folder, inFolder));
}

/**
 * The short plan init prints by default.
 * New and unchanged files are counted by folder; every path that touches the user's own files keeps its own row.
 */
export function condensePlan(summaries: readonly PathSummary[]): readonly PlanRow[] {
  return PLAN_GROUPS.flatMap((group) => {
    const inGroup = summaries
      .filter((summary) => summary.group === group)
      .sort((left, right) => compareText(left.path, right.path));
    if (CONDENSED_GROUPS.includes(group)) return rowsByFolder(group, inGroup);
    return inGroup.map((summary): PlanRow => ({ kind: 'path', summary }));
  });
}
