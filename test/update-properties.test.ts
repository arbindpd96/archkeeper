import fc from 'fast-check';
import { findNodeAtLocation, type Node, parseTree } from 'jsonc-parser';
import { describe, expect, it } from 'vitest';
import { readLock } from '../src/core/lock.js';
import { MCP_FILE, SETTINGS_FILE } from '../src/core/manifest-schema.js';
import { type Plan, planInstall } from '../src/core/plan.js';
import { fateOf, summarizePlan } from '../src/core/plan-summary.js';
import type { PathState } from '../src/core/plan-types.js';
import { planUpdate } from '../src/core/update-plan.js';
import { applied, CONTEXT, TEST_BRAND, TEST_KIT, textAt } from './plan-fixtures.js';
import { leftRule, ownershipOf } from './update-catalog.js';
import {
  BLOCKS,
  blockBody,
  bodies,
  commentLines,
  denyOf,
  edited,
  emptyContainers,
  GUARD,
  groupsOf,
  guardGroup,
  hookTimeout,
  type KitChange,
  kitChange,
  kitTree,
  notesText,
  outsideLines,
  OWNED,
  project,
  RULE_SIDECAR,
  RULES,
  ruleText,
  serversOf,
  serverUrl,
  USER_FILE,
  USER_GROUP,
  USER_URL,
  type UserEdits,
  userEdits,
} from './update-fixtures.js';

interface Run {
  readonly change: KitChange;
  readonly edits: UserEdits;
  /** Whether the user commented inside the kit's hook group and MCP server, which a write over either would delete. */
  readonly commented: boolean;
  /** The kit rule the user deleted, if any. */
  readonly deleted: string | undefined;
  readonly before: Map<string, PathState>;
  readonly after: Map<string, PathState>;
}

type Find = (root: Node, text: string) => Node | undefined;

// A comment line put first inside the entry `find` picks in a JSON file, where there is one.
function commentedInside(snapshot: Map<string, PathState>, path: string, find: Find): void {
  if (!snapshot.has(path)) return;
  const text = textAt(snapshot, path);
  const root = parseTree(text);
  const node = root === undefined ? undefined : find(root, text);
  if (node?.type !== 'object') return;
  const at = node.offset + 1;
  snapshot.set(path, { kind: 'file', content: `${text.slice(0, at)}\n// keep: ours\n${text.slice(at)}` });
}

// The user's comment inside the kit's own group, not their own one that runs the bundle too, and the kit's server.
function withEntryComments(snapshot: Map<string, PathState>): void {
  commentedInside(snapshot, SETTINGS_FILE, (root, text) =>
    findNodeAtLocation(root, ['hooks', 'PreToolUse'])?.children?.find(
      (group) => !text.slice(group.offset, group.offset + group.length).includes('--mine'),
    ),
  );
  commentedInside(snapshot, MCP_FILE, (root) => findNodeAtLocation(root, ['mcpServers', 'docs']));
}

function updated(
  change: KitChange,
  edits: UserEdits,
  commented: boolean,
): Run & { readonly lockText: string; readonly plan: Plan } {
  const first = planInstall(kitTree(change, 1), project({}), undefined, CONTEXT);
  const installed = applied(project({}), first);
  const before = edited(installed, edits);
  if (commented) withEntryComments(before);
  const input = {
    tree: kitTree(change, 2),
    snapshot: before,
    lock: first.lock,
    ownership: ownershipOf(change),
  };
  const plan = planUpdate(input, CONTEXT);
  const deleted = edits.deleteRule ? denyOf(installed)[0] : undefined;
  const after = applied(before, plan);
  return { change, edits, commented, deleted, before, after, lockText: plan.lockText, plan };
}

// Every report reads from the operations which files go, and apply reads it from the writes.
function expectDeletionsSaid(plan: Plan): void {
  const gone = summarizePlan(plan).filter((summary) => fateOf(summary) === 'gone');
  const deleted = [...plan.writes].filter(([, content]) => content === null);
  expect(gone.map(({ path }) => path).sort()).toEqual(deleted.map(([path]) => path).sort());
}

const blank = (lines: readonly string[]): number => lines.filter((line) => line === '').length;

// Every line the user wrote outside the blocks stays, and each blank line but the one beside a block the kit takes out.
function expectUserTextKept(
  before: ReadonlyMap<string, PathState>,
  after: ReadonlyMap<string, PathState>,
): void {
  const was = outsideLines(textAt(before, 'AGENTS.md'));
  const now = outsideLines(textAt(after, 'AGENTS.md'));
  const written = (lines: readonly string[]): string[] => lines.filter((line) => line !== '');
  expect(written(now)).toEqual(written(was));
  const has = bodies(textAt(after, 'AGENTS.md'));
  const taken = [...bodies(textAt(before, 'AGENTS.md')).keys()].filter((id) => !has.has(id)).length;
  expect(blank(now)).toBeGreaterThanOrEqual(blank(was) - taken);
}

// A JSON file update empties of the kit's entries goes, so its text is then none.
const jsonText = (snapshot: ReadonlyMap<string, PathState>, path: string): string =>
  snapshot.has(path) ? textAt(snapshot, path) : '';

function expectUserBytesKept({ edits, before, after }: Run): void {
  expectUserTextKept(before, after);
  for (const path of [SETTINGS_FILE, MCP_FILE].filter((file) => before.has(file))) {
    expect(commentLines(jsonText(after, path)), path).toEqual(commentLines(jsonText(before, path)));
  }
  if (edits.userRule !== null) expect(denyOf(after)).toContain(edits.userRule);
  const servers = serversOf(after);
  for (const [name, server] of Object.entries(serversOf(before))) {
    if (name.startsWith('user-') || server.url === USER_URL) expect(servers[name]).toEqual(server);
  }
  for (const path of [USER_FILE, ...(edits.sidecar ? [RULE_SIDECAR] : [])]) {
    if (before.has(path)) expect(textAt(after, path)).toBe(textAt(before, path));
  }
}

function expectEditsKept({ edits, before, after }: Run): void {
  const was = bodies(textAt(before, 'AGENTS.md'));
  const now = bodies(textAt(after, 'AGENTS.md'));
  for (const id of BLOCKS) {
    if (edits.blocks[id] === 'edit') expect(now.get(id)).toBe(was.get(id));
    if (edits.blocks[id] === 'delete') expect(now.has(id)).toBe(false);
  }
  for (const [path, key] of OWNED) {
    if (edits[key] === 'edit') expect(textAt(after, path)).toBe(textAt(before, path));
    if (edits[key] === 'delete') expect(after.has(path)).toBe(false);
  }
}

// A create-only doc is never replaced: edited, deleted or as the kit first wrote it, it stays as it is.
function expectDocKept({ change, edits, before, after }: Run): void {
  if (edits.notes === 'delete') expect(after.has('notes.md')).toBe(false);
  else expect(textAt(after, 'notes.md')).toBe(textAt(before, 'notes.md'));
  if (edits.notes === 'keep') expect(textAt(after, 'notes.md')).toBe(notesText(change, 1));
}

function expectKitBlocks({ change, edits, after }: Run): void {
  const now = bodies(textAt(after, 'AGENTS.md'));
  for (const id of ['alpha', 'beta'] as const) {
    if (edits.blocks[id] === 'keep') expect(now.get(id)).toBe(blockBody(change, id, 2));
  }
  if (edits.blocks.gamma === 'keep') expect(now.has('gamma')).toBe(false);
  expect(now.get('delta')).toBe(change.delta ? blockBody(change, 'delta', 2) : undefined);
}

function expectKitFiles({ change, edits, after }: Run): void {
  if (edits.rule === 'keep') expect(textAt(after, 'rule.md')).toBe(ruleText(change, 2));
  if (edits.gone === 'keep') expect(after.has('gone.md')).toBe(false);
  if (edits.old === 'keep') expect(after.has('old.md')).toBe(false);
  expect(textAt(after, 'new.md')).toBe('kit new\n');
  if (change.hook !== 'none') expect(textAt(after, GUARD)).toBe('kit guard\n');
}

// The user's own group that runs the kit's bundle stays as it is.
// The kit's group gets the new version only if nobody changed it or wrote a comment into it.
function expectKitGroup({ change, edits, commented, after }: Run): void {
  if (change.hook === 'none') return;
  const groups = groupsOf(after);
  if (edits.userGroup) expect(groups).toContainEqual(USER_GROUP);
  const version = commented ? 1 : 2;
  if (edits.hook === 'keep') expect(groups).toContainEqual(guardGroup(hookTimeout(change, version)));
  if (edits.hook === 'edit') {
    expect(groups).toContainEqual({ ...guardGroup(hookTimeout(change, 1)), matcher: 'Edit' });
  }
  if (edits.hook === 'delete') expect(groups).toEqual(edits.userGroup ? [USER_GROUP] : []);
}

// A rule the next version drops goes while unchanged only where it retires the rule; one it does not retire stays.
function expectKitEntries({ change, edits, commented, deleted, after }: Run): void {
  const deny = denyOf(after);
  for (const rule of RULES) {
    const kit = change.v2Rules.includes(rule) || leftRule(change, rule);
    expect(deny.includes(rule), rule).toBe(kit && rule !== deleted);
  }
  if (!edits.divergeServer) expect(serversOf(after).docs?.url).toBe(serverUrl(change, commented ? 1 : 2));
}

// update takes away a list, object or file that it emptied itself. What is empty afterwards was empty before.
function expectNoEmptiedContainer({ before, after }: Run): void {
  for (const path of [SETTINGS_FILE, MCP_FILE]) {
    for (const container of emptyContainers(after, path)) {
      expect(emptyContainers(before, path), `${path} ${container}`).toContain(container);
    }
  }
}

// A sidecar shows exactly where a piece the user edited meets a kit change, and never over a file of the user's.
function expectSidecars({ change, edits, before, after }: Run): void {
  const sidecar = (path: string): string => `${path}${TEST_BRAND.sidecarSuffix}`;
  const blocksMet = (['alpha', 'beta'] as const).some(
    (id) => edits.blocks[id] === 'edit' && change.blocks[id],
  );
  expect(after.has(sidecar('AGENTS.md'))).toBe(blocksMet);
  if (edits.sidecar) expect(textAt(after, RULE_SIDECAR)).toBe(textAt(before, RULE_SIDECAR));
  else expect(after.has(RULE_SIDECAR)).toBe(edits.rule === 'edit' && change.rule);
  for (const path of ['gone.md', 'old.md', 'new.md', 'notes.md', SETTINGS_FILE, MCP_FILE]) {
    expect(after.has(sidecar(path)), path).toBe(false);
  }
}

describe('update through a kit change (#40, ADR-0014)', () => {
  it('loses no user byte, keeps every edit and deletion, applies the kit change elsewhere, and offers sidecars', () => {
    fc.assert(
      fc.property(kitChange, userEdits, fc.boolean(), (change, edits, commented) => {
        const run = updated(change, edits, commented);
        expectUserBytesKept(run);
        expectEditsKept(run);
        expectDocKept(run);
        expectKitBlocks(run);
        expectKitFiles(run);
        expectKitEntries(run);
        expectKitGroup(run);
        expectNoEmptiedContainer(run);
        expectSidecars(run);
        expectDeletionsSaid(run.plan);
      }),
      { numRuns: 1000 },
    );
  });

  it('plans only skips, and writes nothing, when it runs again', () => {
    fc.assert(
      fc.property(kitChange, userEdits, fc.boolean(), (change, edits, commented) => {
        const run = updated(change, edits, commented);
        const read = readLock(run.lockText, TEST_KIT, TEST_BRAND);
        if (read.conflicted) throw new Error('the lock text holds conflict markers');
        const ownership = ownershipOf(change);
        const input = { tree: kitTree(change, 2), snapshot: run.after, lock: read.lock, ownership };
        const again = planUpdate(input, CONTEXT);
        expect(again.ops.filter((op) => op.kind !== 'skip')).toEqual([]);
        expect(again.writes.size).toBe(0);
        expect(again.lockText).toBe(run.lockText);
      }),
      { numRuns: 500 },
    );
  });
});
