import fc from 'fast-check';
import { parse } from 'jsonc-parser';
import { describe, expect, it } from 'vitest';
import { parseBlocks } from '../src/core/blocks-file.js';
import { MCP_FILE, SETTINGS_FILE } from '../src/core/manifest-schema.js';
import { planInstall } from '../src/core/plan.js';
import type { PathState } from '../src/core/plan-types.js';
import { UNINSTALL_REASONS as WHY } from '../src/core/uninstall-outcome.js';
import { planUninstall, type UninstallPlan } from '../src/core/uninstall-plan.js';
import { planUpdate } from '../src/core/update-plan.js';
import { applied, CONTEXT, TEST_BRAND, textAt } from './plan-fixtures.js';
import { leftRule, ownableOf } from './update-catalog.js';
import {
  BLOCKS,
  bodies,
  edited,
  emptyContainers,
  GUARD,
  groupsOf,
  type KitChange,
  kitChange,
  kitTree,
  OWNED,
  project,
  RULE_SIDECAR,
  RULES,
  USER_FILE,
  USER_GROUP,
  type UserEdits,
  userEdits,
  userLines,
} from './update-fixtures.js';

const KIT_FILES = ['rule.md', 'gone.md', 'old.md', 'new.md', 'notes.md', GUARD];
const GUARD_KEY = `${SETTINGS_FILE} hooks.PreToolUse ${GUARD}`;

interface Run {
  readonly change: KitChange;
  readonly edits: UserEdits;
  readonly force: boolean;
  /** The project once the user's edits are made, before any update. */
  readonly touched: Map<string, PathState>;
  readonly before: Map<string, PathState>;
  readonly plan: UninstallPlan;
  readonly after: Map<string, PathState>;
}

function text(snapshot: ReadonlyMap<string, PathState>, path: string): string {
  return snapshot.has(path) ? textAt(snapshot, path) : '';
}

function denyOf(snapshot: ReadonlyMap<string, PathState>): string[] {
  const settings = parse(text(snapshot, SETTINGS_FILE) || '{}') as { permissions?: { deny?: string[] } };
  return settings.permissions?.deny ?? [];
}

function serversOf(snapshot: ReadonlyMap<string, PathState>): Record<string, unknown> {
  return (
    (JSON.parse(text(snapshot, MCP_FILE) || '{}') as { mcpServers?: Record<string, unknown> }).mcpServers ??
    {}
  );
}

// init with the kit's first version, the user's edits, maybe an update to the second version, then uninstall.
function uninstalled(change: KitChange, edits: UserEdits, upgrade: boolean, force: boolean): Run {
  const first = planInstall(kitTree(change, 1), project({}), undefined, CONTEXT);
  const touched = edited(applied(project({}), first), edits);
  const ownable = ownableOf(change);
  const update = upgrade
    ? planUpdate({ tree: kitTree(change, 2), snapshot: touched, lock: first.lock, ownable }, CONTEXT)
    : undefined;
  const before = update === undefined ? touched : applied(touched, update);
  const folders = before.has(USER_FILE) ? [USER_FILE] : [];
  const input = { lock: update?.lock ?? first.lock, snapshot: before, state: [], folders };
  const plan = planUninstall(input, { ownable, brand: TEST_BRAND, force });
  return { change, edits, force, touched, before, plan, after: applied(before, plan) };
}

// The user's own text of AGENTS.md: all of it, or, under force, which removes the blocks they changed, all but blocks.
function userText(snapshot: ReadonlyMap<string, PathState>, force: boolean): string {
  const agents = text(snapshot, 'AGENTS.md');
  if (!force) return agents;
  const { parts } = parseBlocks('AGENTS.md', agents, TEST_BRAND);
  return parts.map((part) => (part.kind === 'text' ? part.text : '')).join('');
}

function expectUserBytesKept({ change, edits, force, before, after }: Run): void {
  expect(userLines(userText(after, force))).toEqual(userLines(userText(before, force)));
  const deny = denyOf(after).filter((rule) => !leftRule(change, rule));
  if (edits.userRule !== null) expect(deny).toEqual([edits.userRule]);
  const mine = Object.entries(serversOf(before)).filter(([name]) => name.startsWith('user-'));
  for (const [name, server] of mine) expect(serversOf(after)[name]).toEqual(server);
  for (const path of [USER_FILE, ...(edits.sidecar ? [RULE_SIDECAR] : [])]) {
    if (before.has(path)) expect(text(after, path)).toBe(text(before, path));
  }
}

// Without force, a removal is only ever of kit content as the kit wrote it, or of a sidecar that holds the kit's.
function expectOnlyKitContentRemoved({ force, plan }: Run): void {
  const allowed: string[] = [WHY.unchanged, WHY.kitSidecar, WHY.emptied, ...(force ? [WHY.forced] : [])];
  for (const op of plan.ops.filter((candidate) => candidate.kind === 'delete')) {
    expect(allowed, `${op.path} ${op.entry ?? ''}`).toContain(op.reason);
  }
}

function expectEditsKeptUnlessForced({ edits, force, before, after }: Run): void {
  const was = bodies(text(before, 'AGENTS.md'));
  const now = bodies(text(after, 'AGENTS.md'));
  for (const id of BLOCKS) {
    if (edits.blocks[id] === 'edit') expect(now.get(id)).toBe(force ? undefined : was.get(id));
  }
  for (const [path, key] of OWNED) {
    if (edits[key] === 'edit' && before.has(path)) expect(after.has(path)).toBe(!force);
  }
  if (edits.notes === 'edit') expect(text(after, 'notes.md')).toBe(text(before, 'notes.md'));
}

const same = (left: object, right: object): boolean => JSON.stringify(left) === JSON.stringify(right);

// The user's own group that runs the kit's bundle stays, but where it is the only one: nothing tells it from the
// kit's group changed, so --force removes it (#41).
function expectUserGroup({ change, edits, force, after }: Run): void {
  if (change.hook === 'none' || !edits.userGroup) return;
  const stays = !(force && edits.hook === 'delete');
  expect(groupsOf(after).some((group) => same(group, USER_GROUP))).toBe(stays);
}

// The kit's group the user changed stays, listed, unless forced, and even then while the user's group makes it
// ambiguous; one left as the kit wrote it goes, and so does the bundle once no group runs it.
function expectKitGroup({ change, edits, force, before, plan, after }: Run): void {
  if (change.hook === 'none') return;
  const groups = groupsOf(after);
  const stays = edits.hook === 'edit' && (!force || edits.userGroup);
  const kit = groupsOf(before).filter((group) => !same(group, USER_GROUP));
  for (const group of kit) expect(groups.some((left) => same(left, group))).toBe(stays);
  if (stays) expect(plan.kept.map((entry) => `${entry.path} ${entry.entry ?? ''}`)).toContain(GUARD_KEY);
  if (groups.length === 0) expect(after.has(GUARD)).toBe(false);
}

// Everything of the kit the user left as the kit wrote it goes: blocks, files, rules and the server; but a rule the
// running kit dropped without retiring it, which no module could own, stays and is listed as left.
function expectUnchangedKitContentGone({ change, edits, plan, after }: Run): void {
  const now = bodies(text(after, 'AGENTS.md'));
  for (const id of [...BLOCKS, 'delta'] as const) {
    if (id === 'delta' || edits.blocks[id] === 'keep') expect(now.has(id), id).toBe(false);
  }
  for (const [path, key] of OWNED) if (edits[key] === 'keep') expect(after.has(path), path).toBe(false);
  for (const path of ['new.md', ...(edits.notes === 'keep' ? ['notes.md'] : [])]) {
    expect(after.has(path), path).toBe(false);
  }
  const kit = denyOf(after).filter((rule) => RULES.includes(rule));
  expect(kit.filter((rule) => !leftRule(change, rule))).toEqual([]);
  for (const rule of kit) {
    expect(plan.kept).toContainEqual({
      path: SETTINGS_FILE,
      entry: `permissions.deny ${rule}`,
      reason: WHY.left,
    });
  }
  if (!edits.divergeServer) expect(serversOf(after).docs).toBeUndefined();
}

// What stays of the kit is exactly what the plan lists as kept, and every sidecar of the kit's is gone.
function expectNothingElseOfTheKit({ plan, after }: Run): void {
  const kept = new Set(plan.kept.map((entry) => `${entry.path} ${entry.entry ?? ''}`.trim()));
  for (const id of bodies(text(after, 'AGENTS.md')).keys()) expect(kept).toContain(`AGENTS.md ${id}`);
  for (const path of KIT_FILES.filter((file) => after.has(file))) expect(kept).toContain(path);
  for (const rule of RULES.filter((kit) => denyOf(after).includes(kit))) {
    expect(kept).toContain(`${SETTINGS_FILE} permissions.deny ${rule}`);
  }
  if (serversOf(after).docs !== undefined) expect(kept).toContain(`${MCP_FILE} mcpServers docs`);
  expect(after.has(`AGENTS.md${TEST_BRAND.sidecarSuffix}`)).toBe(false);
  for (const path of [...after.keys()].filter((file) => file !== RULE_SIDECAR)) {
    expect(path.endsWith(TEST_BRAND.sidecarSuffix), path).toBe(false);
  }
}

// The project was empty before init, so a list, object or file left empty is one the user made empty, even where an
// update to the next version took the kit's last rule out of a list before uninstall ran (#41).
function expectNoKitContainerLeft({ touched, after }: Run): void {
  for (const path of [SETTINGS_FILE, MCP_FILE]) {
    for (const container of emptyContainers(after, path)) {
      expect(emptyContainers(touched, path), `${path} ${container}`).toContain(container);
    }
  }
}

describe('uninstall through the kit and the user edits (#41, ADR-0014)', () => {
  it('keeps every user-authored line and file, and removes only kit content as the kit wrote it, unless forced', () => {
    fc.assert(
      fc.property(kitChange, userEdits, fc.boolean(), fc.boolean(), (change, edits, upgrade, force) => {
        const run = uninstalled(change, edits, upgrade, force);
        expectUserBytesKept(run);
        expectOnlyKitContentRemoved(run);
        expectEditsKeptUnlessForced(run);
        expectUnchangedKitContentGone(run);
        expectNothingElseOfTheKit(run);
        expectUserGroup(run);
        expectKitGroup(run);
        expectNoKitContainerLeft(run);
      }),
      { numRuns: 500 },
    );
  });
});
