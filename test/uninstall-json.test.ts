import { findNodeAtLocation, type JSONPath, parse, parseTree } from 'jsonc-parser';
import { describe, expect, it } from 'vitest';
import { MergeError } from '../src/core/errors.js';
import { withoutNode } from '../src/core/json-entries.js';
import { planInstall } from '../src/core/plan.js';
import type { Ownable, PathState } from '../src/core/plan-types.js';
import { BYTE_ORDER_MARK } from '../src/core/text.js';
import { uninstallJson } from '../src/core/uninstall-json.js';
import { UNINSTALL_REASONS as WHY } from '../src/core/uninstall-outcome.js';
import {
  applied,
  CONTEXT,
  denyEntry,
  fileEntry,
  snapshotOf,
  TEST_BRAND,
  textAt,
  treeOf,
} from './plan-fixtures.js';

const SETTINGS = '.claude/settings.json';
const GUARD = `${TEST_BRAND.hookDir}/guard.mjs`;
const ALL: Ownable = () => true;
const LENIENT = { allowTrailingComma: true };
const hook = { hooks: [{ type: 'command', command: 'node', args: [`\${CLAUDE_PROJECT_DIR}/${GUARD}`] }] };

function cut(text: string, path: JSONPath): string | undefined {
  const root = parseTree(text, [], LENIENT);
  if (root === undefined) throw new Error('not JSON');
  const value = findNodeAtLocation(root, path);
  const node = typeof path.at(-1) === 'number' ? value : value?.parent;
  return node === undefined ? undefined : withoutNode(text, node);
}

// The settings file once init added the kit's `$schema`, deny rules and guard registration to `user`.
function installed(user: string | undefined): { text: string; lock: ReadonlyMap<string, string> } {
  const content = `${JSON.stringify({ hooks: { PreToolUse: [hook] } })}\n`;
  const hooks = { strategy: 'json', module: 'm', content, keys: [`hooks.PreToolUse ${GUARD}`] } as const;
  const tree = treeOf(
    [GUARD, fileEntry('export {};\n')],
    [SETTINGS, hooks],
    [SETTINGS, denyEntry(['Bash(rm -rf:*)', 'Read(**/.env)'])],
  );
  const start = snapshotOf(user === undefined ? {} : { [SETTINGS]: user });
  const plan = planInstall(tree, start, undefined, CONTEXT);
  return { text: textAt(applied(start, plan), SETTINGS), lock: plan.lock.json.get(SETTINGS) ?? new Map() };
}

function uninstalled(
  text: string,
  lock: ReadonlyMap<string, string>,
  force = false,
): string | null | undefined {
  const state: PathState = { kind: 'file', content: text };
  return uninstallJson({ path: SETTINGS, state, lock, ownable: ALL, force }).content;
}

function comments(text: string): string[] {
  return text
    .split('\n')
    .filter((line) => /\/\/|\/\*/u.test(line))
    .map((line) => line.trim());
}

describe('withoutNode (#41)', () => {
  it.each<[string, string, JSONPath, string]>([
    [
      'the first property, keeping the comment below it',
      '{\n  "a": 1,\n  // b\n  "b": 2\n}\n',
      ['a'],
      '{\n  // b\n  "b": 2\n}\n',
    ],
    [
      'the last property, keeping the comment above it',
      '{\n  "a": 1,\n  // b\n  "b": 2\n}\n',
      ['b'],
      '{\n  "a": 1\n  // b\n}\n',
    ],
    ['the first of two items on one line', '{ "deny": ["a", "b"] }', ['deny', 0], '{ "deny": ["b"] }'],
    ['the last of two items on one line', '{ "deny": ["a", "b"] }', ['deny', 1], '{ "deny": ["a"] }'],
    [
      'an item with a comment after its comma',
      '{ "d": [\n  "a", // a\n  "b"\n] }',
      ['d', 1],
      '{ "d": [\n  "a" // a\n] }',
    ],
    ['a property of a CRLF file', '{\r\n  "a": 1,\r\n  "b": 2\r\n}\r\n', ['a'], '{\r\n  "b": 2\r\n}\r\n'],
    ['the only item', '{ "deny": ["a"] }', ['deny', 0], '{ "deny": [] }'],
  ])('takes out %s with its comma, keeping every comment', (_name, text, path, expected) => {
    expect(cut(text, path)).toBe(expected);
  });

  it('refuses an entry that holds a comment, which belongs to the user', () => {
    expect(cut('{ "hooks": [{ "a": 1 /* mine */ }] }', ['hooks', 0])).toBeUndefined();
  });
});

describe('uninstallJson (#41, ADR-0014)', () => {
  it("gives back the user's settings deep-equal, with every comment and their own copy of a kit rule", () => {
    const user =
      '{\n  // Reviewed in PRs.\n  "model": "opus",\n  "permissions": { "deny": ["Read(**/.env)"] },\n}\n';
    const { text, lock } = installed(user);
    const after = uninstalled(text, lock) ?? '';
    expect(parse(after, [], LENIENT)).toEqual(parse(user, [], LENIENT));
    expect(comments(after)).toEqual(['// Reviewed in PRs.']);
  });

  it('deletes a file it left as an empty object, and keeps one that still holds a comment', () => {
    const { text, lock } = installed(undefined);
    expect(uninstalled(text, lock)).toBeNull();
    const commented = installed('{\n  // Ours.\n}\n');
    expect(uninstalled(commented.text, commented.lock)).toBe('{\n  // Ours.\n}\n');
  });

  it("keeps a container that holds the user's entries or a comment, and the user's entry under a kit key", () => {
    const user =
      '{\n  "hooks": {\n    // Team hooks go here.\n    "Stop": []\n  },\n  "permissions": { "deny": ["Bash(curl:*)"] }\n}\n';
    const { text, lock } = installed(user);
    const after = uninstalled(text, lock) ?? '';
    expect(parse(after, [], LENIENT)).toEqual(parse(user, [], LENIENT));
    expect(comments(after)).toEqual(['// Team hooks go here.']);
  });

  it('takes a pre-existing empty list with the kit entries it held, the known gap the lock leaves (#41)', () => {
    const { text, lock } = installed('{\n  "model": "opus",\n  "permissions": { "deny": [] }\n}\n');
    expect(parse(uninstalled(text, lock) ?? '', [], LENIENT)).toEqual({ model: 'opus' });
  });

  it('keeps a kit entry the user changed, and removes it with force', () => {
    const { text, lock } = installed(undefined);
    const changed = text.replace('"Bash(rm -rf:*)"', '"Bash(rm -rf /tmp:*)"');
    const kept = uninstallJson({
      path: SETTINGS,
      state: { kind: 'file', content: changed },
      lock,
      ownable: ALL,
      force: false,
    });
    expect(kept.kept).toEqual([]);
    expect(parse(kept.content ?? '', [], LENIENT)).toEqual({
      permissions: { deny: ['Bash(rm -rf /tmp:*)'] },
    });
    const timed = text.replace('"args"', '"timeout": 20, "args"');
    expect(uninstalled(timed, lock)).toContain('"timeout": 20');
    expect(uninstalled(timed, lock, true)).toBeNull();
  });

  it('keeps a kit entry that holds a comment of the user, even with force', () => {
    const { text, lock } = installed(undefined);
    const commented = text.replace('"command": "node"', '"command": "node" /* ours */');
    const outcome = uninstallJson({
      path: SETTINGS,
      state: { kind: 'file', content: commented },
      lock,
      ownable: ALL,
      force: true,
    });
    expect(outcome.kept).toEqual([
      { path: SETTINGS, entry: `hooks.PreToolUse ${GUARD}`, reason: WHY.comment },
    ]);
    expect(outcome.content).toContain('/* ours */');
  });

  it('keeps the byte-order mark of a file it edits, and a comment beside an entry it takes out', () => {
    const { text, lock } = installed('{ "model": "opus" }\n');
    const marked = `${BYTE_ORDER_MARK}${text.replace('"Read(**/.env)"', '"Read(**/.env)" // why')}`;
    const after = uninstalled(marked, lock) ?? '';
    expect(after.startsWith(`${BYTE_ORDER_MARK}{`)).toBe(true);
    expect(parse(after.slice(1), [], LENIENT)).toEqual({ model: 'opus', permissions: { deny: [] } });
    expect(comments(after)).toEqual(['// why']);
  });

  it('keeps every entry of a symlinked file, and skips the entries of a missing one', () => {
    const { lock } = installed(undefined);
    const symlink = uninstallJson({
      path: SETTINGS,
      state: { kind: 'symlink' },
      lock,
      ownable: ALL,
      force: true,
    });
    expect(symlink.kept.map((kept) => kept.reason)).toEqual([...lock.keys()].map(() => WHY.symlink));
    const gone = uninstallJson({ path: SETTINGS, state: undefined, lock, ownable: ALL, force: false });
    expect([gone.kept, gone.content, gone.ops.every((op) => op.reason === WHY.gone)]).toEqual([
      [],
      undefined,
      true,
    ]);
  });

  it('throws MergeError before any change on malformed JSON', () => {
    const { lock } = installed(undefined);
    expect(() => uninstalled('{ "permissions": ', lock)).toThrow(MergeError);
  });
});
