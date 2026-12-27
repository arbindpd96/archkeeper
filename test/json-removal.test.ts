import { findNodeAtLocation, parse, parseTree } from 'jsonc-parser';
import { describe, expect, it } from 'vitest';
import { contentHash } from '../src/core/hash.js';
import { type JsonJob, planJson } from '../src/core/json-plan.js';
import { AMBIGUOUS } from '../src/core/json-step.js';
import type { PathState } from '../src/core/plan-types.js';
import type { RenderedEntry } from '../src/core/render-tree.js';
import { compareText } from '../src/core/text.js';
import { uninstallJson } from '../src/core/uninstall-json.js';
import { UNINSTALL_REASONS as WHY } from '../src/core/uninstall-outcome.js';
import { fixtureCopy } from './helpers.js';
import { runInit, runUpdate } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { configure, edit, read, SETTINGS } from './update-helpers.js';

const GUARD = `${TEST_BRAND.hookDir}/guard.mjs`;
const STOP = `${TEST_BRAND.hookDir}/stop-check.mjs`;
const GUARD_KEY = `hooks.PreToolUse ${GUARD}`;
const STOP_KEY = `hooks.Stop ${STOP}`;
const RULE_KEY = 'permissions.deny Read(**/.env)';
const COMMENT = '  // Our hooks, reviewed in PRs.\n';

const groupOf = (script: string, timeout = 10): object => ({
  hooks: [{ type: 'command', command: 'node', args: [`\${CLAUDE_PROJECT_DIR}/${script}`], timeout }],
});

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value !== 'object' || value === null) return JSON.stringify(value);
  const entries = Object.entries(value).map(([key, inner]) => `${JSON.stringify(key)}:${canonical(inner)}`);
  return `{${entries.sort(compareText).join(',')}}`;
}

const hashOf = (value: unknown): string => contentHash(canonical(value));
const file = (content: string): PathState => ({ kind: 'file', content });
const SCHEMA = 'https://json.schemastore.org/claude-code-settings.json';

// The kit renders only the guard; the lock also owns the stop check's group, `$schema` and a deny rule.
const GUARD_ENTRY: RenderedEntry = {
  strategy: 'json',
  module: 'safety',
  content: `${JSON.stringify({ hooks: { PreToolUse: [groupOf(GUARD)] } }, null, 2)}\n`,
  keys: [GUARD_KEY],
};

function plan(
  text: string,
  lock: Readonly<Record<string, string>>,
  entries = [GUARD_ENTRY],
): ReturnType<typeof planJson> {
  const job: JsonJob = {
    path: SETTINGS,
    entries,
    state: file(text),
    sidecar: undefined,
    lock: new Map(Object.entries(lock)),
    isRemoved: () => false,
    ownable: () => true,
    script: () => 'kit',
    brand: TEST_BRAND,
  };
  return planJson(job);
}

function written(outcome: ReturnType<typeof planJson>): string {
  if (typeof outcome.content !== 'string') throw new Error('nothing was written');
  return outcome.content;
}

const SETTINGS_TEXT = [
  '{',
  `  "$schema": "${SCHEMA}",`,
  COMMENT.trimEnd(),
  '  "hooks": {',
  `    "PreToolUse": [${JSON.stringify(groupOf(GUARD))}],`,
  '    "Stop": [',
  `      ${JSON.stringify(groupOf(STOP))},`,
  '      // Team rule: our own Stop hook, reviewed in PRs.',
  '      { "hooks": [{ "type": "command", "command": "./team-stop.sh" }] }',
  '    ]',
  '  },',
  '  "permissions": {',
  '    "deny": [',
  '      "Read(**/.env)",',
  '      // Keep secrets out of reach.',
  '      "Read(secrets/**)"',
  '    ]',
  '  }',
  '}',
  '',
].join('\n');

const LOCK = {
  $schema: hashOf(SCHEMA),
  [GUARD_KEY]: hashOf(groupOf(GUARD)),
  [STOP_KEY]: hashOf(groupOf(STOP)),
  [RULE_KEY]: hashOf('Read(**/.env)'),
};

describe("update's JSON removals keep every comment beside the entry (#40)", () => {
  it("drops a left-out module's group, `$schema` kept, and the comment between it and the user's group stays", () => {
    const text = written(plan(SETTINGS_TEXT, LOCK));
    expect(text).toContain('      // Team rule: our own Stop hook, reviewed in PRs.\n');
    expect(text).toContain('      // Keep secrets out of reach.\n');
    expect(text).toContain(COMMENT);
    expect(text).not.toContain('stop-check.mjs');
    expect(text).not.toContain('"Read(**/.env)"');
    expect(parse(text)).toMatchObject({
      hooks: { Stop: [{ hooks: [{ command: './team-stop.sh' }] }] },
      permissions: { deny: ['Read(secrets/**)'] },
    });
  });

  it('removes a leading `$schema` the kit no longer writes and keeps the comment above the next key', () => {
    const outcome = plan(SETTINGS_TEXT, LOCK, []);
    const text = written(outcome);
    expect(text).not.toContain('$schema');
    expect(text.startsWith(`{\n${COMMENT}  "hooks": {\n`)).toBe(true);
    expect(outcome.ops.find((op) => op.entry === '$schema')).toMatchObject({ kind: 'delete' });
  });

  it('keeps, and owns still, an entry that holds a comment, with a reason update prints as kept', () => {
    const commented = SETTINGS_TEXT.replace(
      `      ${JSON.stringify(groupOf(STOP))},`,
      `      { "hooks": [ /* the team's timeout */ ${JSON.stringify(groupOf(STOP, 10)).slice(10)},`,
    );
    expect(parse(commented)).toMatchObject({ hooks: { Stop: [groupOf(STOP), {}] } });
    const outcome = plan(commented, LOCK);
    expect(written(outcome)).toContain("/* the team's timeout */");
    expect(outcome.json?.get(STOP_KEY)).toBe(LOCK[STOP_KEY]);
    expect(outcome.ops.find((op) => op.entry === STOP_KEY)).toMatchObject({
      kind: 'skip',
      reason: 'the kit no longer writes it, but it holds a comment; kept',
    });
  });

  it('takes back the registration of a deleted script, the comment after it kept', () => {
    const entry: RenderedEntry = {
      ...GUARD_ENTRY,
      content: `${JSON.stringify({ hooks: { Stop: [groupOf(STOP)] } }, null, 2)}\n`,
      keys: [STOP_KEY],
    };
    const outcome = planJson({
      path: SETTINGS,
      entries: [entry],
      state: file(SETTINGS_TEXT),
      sidecar: undefined,
      lock: new Map([[STOP_KEY, hashOf(groupOf(STOP))]]),
      isRemoved: () => false,
      ownable: () => true,
      script: () => 'missing',
      brand: TEST_BRAND,
    });
    expect(written(outcome)).toContain('      // Team rule: our own Stop hook, reviewed in PRs.\n');
    expect(written(outcome)).not.toContain('stop-check.mjs');
  });
});

describe('update drops the lists and objects its own removals empty, as uninstall does (#41)', () => {
  const text = [
    '{',
    `  "$schema": "${SCHEMA}",`,
    `  "hooks": { "PreToolUse": [${JSON.stringify(groupOf(GUARD))}], "Stop": [${JSON.stringify(groupOf(STOP))}] },`,
    '  "permissions": {',
    '    "deny": [',
    '      // Keep secrets out of reach.',
    '      "Read(**/.env)"',
    '    ]',
    '  }',
    '}',
    '',
  ].join('\n');

  it('drops the Stop list its last group leaves, and keeps a list that holds a comment', () => {
    const left = written(plan(text, LOCK));
    expect(left).toContain('// Keep secrets out of reach.');
    expect(parse(left)).toEqual({
      $schema: SCHEMA,
      hooks: { PreToolUse: [groupOf(GUARD)] },
      permissions: { deny: [] },
    });
  });

  it('deletes the file once nothing but an empty object is left, with an op that says so', () => {
    const outcome = plan(text.replace('      // Keep secrets out of reach.\n', ''), LOCK, []);
    expect(outcome.content).toBeNull();
    expect(outcome.json?.size).toBe(0);
    expect(outcome.ops.at(-1)).toMatchObject({ kind: 'delete', path: SETTINGS });
    expect(outcome.ops.at(-1)?.entry).toBeUndefined();
  });
});

describe("a user's own group that runs a kit bundle ahead of the kit's (#40, #41)", () => {
  const userGroup = { matcher: 'Bash', ...groupOf(GUARD, 30) };
  const settings = { $schema: SCHEMA, hooks: { PreToolUse: [userGroup, groupOf(GUARD)] } };
  const text = `${JSON.stringify(settings, null, 2)}\n`;
  const lock = { $schema: hashOf(SCHEMA), [GUARD_KEY]: hashOf(groupOf(GUARD)) };

  it("is never taken for the kit's: update finds the kit's group unchanged and writes nothing", () => {
    const outcome = plan(text, lock);
    expect(outcome.content).toBeUndefined();
    expect(outcome.ops.find((op) => op.entry === GUARD_KEY)).toMatchObject({
      kind: 'skip',
      reason: 'unchanged',
    });
  });

  it("stays when uninstall, with or without --force, removes the kit's group", () => {
    for (const force of [false, true]) {
      const owned = new Map(Object.entries(lock));
      const outcome = uninstallJson({
        path: SETTINGS,
        state: file(text),
        lock: owned,
        ownable: () => true,
        force,
      });
      expect(parse(outcome.content ?? '')).toEqual({ hooks: { PreToolUse: [userGroup] } });
    }
  });
});

describe("a user's own group ahead of a kit group the user changed or deleted (#40, #41)", () => {
  const userGroup = { matcher: 'Bash', ...groupOf(GUARD, 5) };
  const lock = { $schema: hashOf(SCHEMA), [GUARD_KEY]: hashOf(groupOf(GUARD, 30)) };
  const textOf = (groups: readonly object[]): string =>
    `${JSON.stringify({ $schema: SCHEMA, hooks: { PreToolUse: groups } }, null, 2)}\n`;
  const uninstalled = (text: string, force: boolean): ReturnType<typeof uninstallJson> => {
    const owned = new Map(Object.entries(lock));
    return uninstallJson({ path: SETTINGS, state: file(text), lock: owned, ownable: () => true, force });
  };

  it('keeps both groups, listed, when uninstall runs with or without --force', () => {
    const groups = [userGroup, groupOf(GUARD, 20)];
    for (const force of [false, true]) {
      const outcome = uninstalled(textOf(groups), force);
      expect(parse(outcome.content ?? '')).toEqual({ hooks: { PreToolUse: groups } });
      expect(outcome.kept).toEqual([{ path: SETTINGS, entry: GUARD_KEY, reason: WHY.ambiguous }]);
    }
  });

  it("never adopts the user's group, even when it holds the kit's new version, and writes nothing", () => {
    const outcome = plan(textOf([groupOf(GUARD), groupOf(GUARD, 20)]), lock);
    expect(outcome.content).toBeUndefined();
    expect(outcome.json?.get(GUARD_KEY)).toBe(lock[GUARD_KEY]);
    expect(outcome.ops.find((op) => op.entry === GUARD_KEY)).toMatchObject({
      kind: 'skip',
      reason: AMBIGUOUS,
    });
  });

  it("reads a lone group not as the kit wrote it as the kit's, changed: kept, and removed only with --force", () => {
    const text = textOf([userGroup]);
    expect(uninstalled(text, false).kept).toEqual([
      { path: SETTINGS, entry: GUARD_KEY, reason: WHY.changed },
    ]);
    expect(uninstalled(text, true).content).toBeNull();
    expect(plan(text, lock).content).toBeUndefined();
  });
});

describe('update removes a left-out module end to end, keeping the comments beside it (#40)', () => {
  it("keeps the team's comment and Stop group once the config leaves the stop check out", async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await runInit(dir, ['--yes', '--preset', 'full', '--stop-check'])).code).toBe(0);
    const team = '      // Team rule: our own Stop hook, reviewed in PRs.\n';
    edit(dir, SETTINGS, (text) => {
      const root = parseTree(text);
      const stop = root === undefined ? undefined : findNodeAtLocation(root, ['hooks', 'Stop']);
      if (stop === undefined) throw new Error('init wrote no Stop hook');
      const end = stop.offset + stop.length - 1;
      const mine = `,\n${team}      { "hooks": [{ "type": "command", "command": "./team-stop.sh" }] }\n    `;
      return `${text.slice(0, end).trimEnd()}${mine}${text.slice(end)}`;
    });
    configure(dir, { modules: { remove: ['stop-check'] } });
    const result = await runUpdate(dir, ['--yes']);
    expect(result.stderr).toBe('');
    expect(result.code).toBe(0);
    expect(read(dir, SETTINGS)).toContain(team);
    expect(read(dir, SETTINGS)).toContain('./team-stop.sh');
    expect(read(dir, SETTINGS)).not.toContain('stop-check.mjs');
  });
});
