import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { readLock } from '../src/core/lock.js';
import { MCP_FILE, SETTINGS_FILE } from '../src/core/manifest-schema.js';
import { planInstall } from '../src/core/plan.js';
import type { PathState } from '../src/core/plan-types.js';
import { planUpdate } from '../src/core/update-plan.js';
import { applied, CONTEXT, TEST_BRAND, TEST_KIT, textAt } from './plan-fixtures.js';
import {
  BLOCKS,
  blockBody,
  bodies,
  commentLines,
  denyOf,
  edited,
  GUARD,
  groupsOf,
  guardGroup,
  hookTimeout,
  type KitChange,
  kitChange,
  kitTree,
  notesText,
  outsideLines,
  OWNABLE,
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
  /** The kit rule the user deleted, if any. */
  readonly deleted: string | undefined;
  readonly before: Map<string, PathState>;
  readonly after: Map<string, PathState>;
}

function updated(change: KitChange, edits: UserEdits): Run & { readonly lockText: string } {
  const first = planInstall(kitTree(change, 1), project({}), undefined, CONTEXT);
  const installed = applied(project({}), first);
  const before = edited(installed, edits);
  const input = { tree: kitTree(change, 2), snapshot: before, lock: first.lock, ownable: OWNABLE };
  const plan = planUpdate(input, CONTEXT);
  const deleted = edits.deleteRule ? denyOf(installed)[0] : undefined;
  return { change, edits, deleted, before, after: applied(before, plan), lockText: plan.lockText };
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

function expectUserBytesKept({ edits, before, after }: Run): void {
  expectUserTextKept(before, after);
  if (before.has(SETTINGS_FILE)) {
    expect(commentLines(textAt(after, SETTINGS_FILE))).toEqual(commentLines(textAt(before, SETTINGS_FILE)));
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

// A create-only doc is never replaced (#40): edited, deleted or as the kit first wrote it, it stays as it is.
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

// The user's own group that runs the kit's bundle stays as it is, and the kit's gets the new version while unchanged.
function expectKitGroup({ change, edits, after }: Run): void {
  if (change.hook === 'none') return;
  const groups = groupsOf(after);
  if (edits.userGroup) expect(groups).toContainEqual(USER_GROUP);
  if (edits.hook === 'keep') expect(groups).toContainEqual(guardGroup(hookTimeout(change, 2)));
  if (edits.hook === 'edit') {
    expect(groups).toContainEqual({ ...guardGroup(hookTimeout(change, 1)), matcher: 'Edit' });
  }
  if (edits.hook === 'delete') expect(groups).toEqual(edits.userGroup ? [USER_GROUP] : []);
}

function expectKitEntries({ change, edits, deleted, after }: Run): void {
  const deny = denyOf(after);
  for (const rule of RULES) {
    expect(deny.includes(rule), rule).toBe(change.v2Rules.includes(rule) && rule !== deleted);
  }
  if (!edits.divergeServer) expect(serversOf(after).docs?.url).toBe(serverUrl(change, 2));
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
      fc.property(kitChange, userEdits, (change, edits) => {
        const run = updated(change, edits);
        expectUserBytesKept(run);
        expectEditsKept(run);
        expectDocKept(run);
        expectKitBlocks(run);
        expectKitFiles(run);
        expectKitEntries(run);
        expectKitGroup(run);
        expectSidecars(run);
      }),
      { numRuns: 1000 },
    );
  });

  it('plans only skips, and writes nothing, when it runs again', () => {
    fc.assert(
      fc.property(kitChange, userEdits, (change, edits) => {
        const run = updated(change, edits);
        const read = readLock(run.lockText, TEST_KIT, TEST_BRAND);
        if (read.conflicted) throw new Error('the lock text holds conflict markers');
        const input = { tree: kitTree(change, 2), snapshot: run.after, lock: read.lock, ownable: OWNABLE };
        const again = planUpdate(input, CONTEXT);
        expect(again.ops.filter((op) => op.kind !== 'skip')).toEqual([]);
        expect([again.writes.size, again.moves.length]).toEqual([0, 0]);
        expect(again.lockText).toBe(run.lockText);
      }),
      { numRuns: 500 },
    );
  });
});
