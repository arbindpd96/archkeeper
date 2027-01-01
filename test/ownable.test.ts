import { describe, expect, it } from 'vitest';
import { HELD_REASONS, keepingRegisteredScripts } from '../src/core/held-scripts.js';
import { loadModule } from '../src/core/loader.js';
import { SETTINGS_FILE } from '../src/core/manifest-schema.js';
import { catalogOwnable } from '../src/core/ownable.js';
import { planInstall, planKeepingRegistered } from '../src/core/plan.js';
import type { Ownable } from '../src/core/plan-types.js';
import { LOCAL_SETTINGS_FILE } from '../src/core/targets.js';
import { KIT, renderedKit } from './init-helpers.js';
import { memoryReader, richManifest, richSources } from './kit-fixtures.js';
import {
  applied,
  blockEntry,
  CONTEXT,
  fileEntry,
  opsOf,
  snapshotOf,
  TEST_BRAND,
  textAt,
  treeOf,
} from './plan-fixtures.js';

const MANIFESTS = [...KIT.modules.values()].map((kit) => kit.manifest);
const OWNABLE = catalogOwnable(MANIFESTS, TEST_BRAND);
const HOOKS = TEST_BRAND.hookDir;
const STOP_CHECK = `${HOOKS}/stop-check.mjs`;
const RICH = loadModule(
  'rich',
  memoryReader({ 'modules/rich/module.json': JSON.stringify(richManifest()), ...richSources() }),
).manifest;

describe('catalogOwnable (#40, ADR-0014)', () => {
  it.each([
    ['an owned skill of a module the config leaves out', '.claude/skills/why/SKILL.md', undefined],
    ['a create-only doc', 'docs/decisions.md', undefined],
    ['a hook bundle', STOP_CHECK, undefined],
    ['a block', 'AGENTS.md', 'knowledge'],
    ['the gitignore block of a module', '.gitignore', 'base'],
    ["the kit's own attributes block", '.gitattributes', 'base-blobs'],
    ['a deny rule', SETTINGS_FILE, 'permissions.deny Bash(rm -rf:*)'],
    ['a hook registration', SETTINGS_FILE, `hooks.Stop ${STOP_CHECK}`],
    [
      'a bundle registered on another event by an earlier kit',
      SETTINGS_FILE,
      `hooks.PreCompact ${STOP_CHECK}`,
    ],
    ["the kit's settings $schema", SETTINGS_FILE, '$schema'],
  ])('owns %s', (_name, path, entry) => {
    expect(OWNABLE(path, entry)).toBe(true);
  });

  it.each([
    ['a user file', 'src/index.ts', undefined],
    ['a user file in the hook folder', `${HOOKS}/mine.mjs`, undefined],
    ['a block no module writes', 'AGENTS.md', 'team-rules'],
    ['a block id in a file no module writes it to', 'CLAUDE.md', 'knowledge'],
    ['a user deny rule', SETTINGS_FILE, 'permissions.deny Read(secrets/**)'],
    ['a registration of a user script', SETTINGS_FILE, `hooks.Stop ${HOOKS}/mine.mjs`],
    ['an entry inside a whole file', 'docs/decisions.md', 'x'],
  ])('does not own %s', (_name, path, entry) => {
    expect(OWNABLE(path, entry)).toBe(false);
  });

  it('owns the retired files, the registrations of a retired bundle on any event, and the MCP servers', () => {
    const ownable = catalogOwnable([RICH], TEST_BRAND);
    expect(ownable(`${HOOKS}/old-guard.mjs`)).toBe(true);
    expect(ownable(SETTINGS_FILE, `hooks.Stop ${HOOKS}/old-guard.mjs`)).toBe(true);
    expect(ownable('.claude/skills/old-why/SKILL.md')).toBe(true);
    expect(ownable(SETTINGS_FILE, 'hooks.Stop .claude/skills/old-why/SKILL.md')).toBe(false);
    expect(ownable('.mcp.json', 'mcpServers graph')).toBe(true);
  });

  it('owns the retired blocks, permission rules and MCP servers, which no module writes any more', () => {
    const ownable = catalogOwnable([RICH], TEST_BRAND);
    expect(ownable('CLAUDE.md', 'old-rules')).toBe(true);
    expect(ownable(SETTINGS_FILE, 'permissions.ask Bash(git push:*)')).toBe(true);
    expect(ownable(SETTINGS_FILE, 'permissions.deny Bash(git push -f:*)')).toBe(true);
    expect(ownable('.mcp.json', 'mcpServers old-docs')).toBe(true);
    expect(ownable(SETTINGS_FILE, 'permissions.deny Bash(git push:*)')).toBe(false);
  });

  it("owns the same under each legacy slug's names", () => {
    expect(OWNABLE('.claude/hooks/oldkit/guard-bash.mjs')).toBe(true);
    expect(OWNABLE(SETTINGS_FILE, 'hooks.PreToolUse .claude/hooks/oldkit/guard-bash.mjs')).toBe(true);
    expect(catalogOwnable([RICH], TEST_BRAND)('.claude/hooks/oldkit/old-guard.mjs')).toBe(true);
    expect(OWNABLE('.claude/hooks/newkit/guard-bash.mjs')).toBe(false);
  });
});

describe('update with the catalog ownable', () => {
  const full = renderedKit(['base', 'safety', 'feature-memory', 'stop-check']);
  const withoutStopCheck = renderedKit(['base', 'safety', 'feature-memory']);
  const first = planInstall(full, snapshotOf(), undefined, CONTEXT);
  const installed = applied(snapshotOf(), first);

  it("removes the bundle and registration of a module the config now leaves out, while they are the kit's", () => {
    const plan = planKeepingRegistered(withoutStopCheck, installed, first.lock, {
      ...CONTEXT,
      ownable: OWNABLE,
    });
    expect(plan.writes.get(STOP_CHECK)).toBeNull();
    expect(opsOf(plan)).toContain(`delete ${SETTINGS_FILE}#hooks.Stop ${STOP_CHECK}`);
    expect(textAt(applied(installed, plan), SETTINGS_FILE)).not.toContain('stop-check.mjs');
  });

  it('keeps the bundle while a registration the user changed still runs it', () => {
    const settings = textAt(installed, SETTINGS_FILE).replace('"timeout": 600', '"timeout": 120');
    const changed = new Map(installed).set(SETTINGS_FILE, { kind: 'file', content: settings });
    const plan = planKeepingRegistered(withoutStopCheck, changed, first.lock, {
      ...CONTEXT,
      ownable: OWNABLE,
    });
    expect(plan.writes.has(STOP_CHECK)).toBe(false);
    expect(plan.lock.files.get(STOP_CHECK)).toEqual(first.lock.files.get(STOP_CHECK));
    expect(textAt(applied(changed, plan), SETTINGS_FILE)).toContain('"timeout": 120');
    expect(plan.ops.find((op) => op.path === STOP_CHECK)).toMatchObject({
      kind: 'skip',
      reason: `the kit no longer writes it, but ${HELD_REASONS.registered}; kept`,
    });
  });

  it('keeps every bundle it would delete while the settings are a symlink, which may register any of them', () => {
    const linked = new Map(installed).set(SETTINGS_FILE, { kind: 'symlink' });
    const plan = planKeepingRegistered(withoutStopCheck, linked, first.lock, {
      ...CONTEXT,
      ownable: OWNABLE,
    });
    expect(plan.writes.has(STOP_CHECK)).toBe(false);
    expect(plan.ops.find((op) => op.path === STOP_CHECK)?.reason).toBe(
      `the kit no longer writes it, but ${HELD_REASONS.unread}; kept`,
    );
  });
});

describe('keepingRegisteredScripts', () => {
  const script = `${HOOKS}/guard.mjs`;
  const tree = treeOf([script, fileEntry('// guard\n')]);
  const first = planInstall(tree, snapshotOf(), undefined, CONTEXT);
  const installed = applied(snapshotOf(), first);
  const userSettings = JSON.stringify({
    hooks: {
      PreToolUse: [
        { hooks: [{ type: 'command', command: 'node', args: [`\${CLAUDE_PROJECT_DIR}/${script}`] }] },
      ],
    },
  });
  const everything: Ownable = () => true;
  const dropping = planInstall(treeOf(), installed, first.lock, { ...CONTEXT, ownable: everything });

  it("keeps a script that the user's own registration runs, on any event, and says why", () => {
    expect(dropping.writes.get(script)).toBeNull();
    const settings = snapshotOf({ [SETTINGS_FILE]: userSettings });
    expect([...keepingRegisteredScripts(dropping, settings, TEST_BRAND)]).toEqual([
      [script, HELD_REASONS.registered],
    ]);
  });

  it('keeps a script that a registration in the local settings runs, which the kit never writes', () => {
    const local = snapshotOf({ [LOCAL_SETTINGS_FILE]: userSettings });
    expect([...keepingRegisteredScripts(dropping, local, TEST_BRAND)]).toEqual([
      [script, HELD_REASONS.registeredLocally],
    ]);
    const linked = new Map([[LOCAL_SETTINGS_FILE, { kind: 'symlink' } as const]]);
    expect([...keepingRegisteredScripts(dropping, linked, TEST_BRAND)]).toEqual([
      [script, HELD_REASONS.unreadLocally],
    ]);
  });

  it('keeps a script that a shell-form registration names, in either settings file', () => {
    const command = `node "$CLAUDE_PROJECT_DIR/${script}" --strict`;
    const shell = JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ type: 'command', command }] }] } });
    expect([
      ...keepingRegisteredScripts(dropping, snapshotOf({ [SETTINGS_FILE]: shell }), TEST_BRAND),
    ]).toEqual([[script, HELD_REASONS.registered]]);
    const local = snapshotOf({ [LOCAL_SETTINGS_FILE]: shell.replaceAll('/', '\\\\') });
    expect([...keepingRegisteredScripts(dropping, local, TEST_BRAND)]).toEqual([
      [script, HELD_REASONS.registeredLocally],
    ]);
  });

  it('keeps a script that an argument of a node handler names by its relative path, in either settings file', () => {
    const handler = { type: 'command', command: 'node', args: ['--no-warnings', script] };
    const relative = JSON.stringify({ hooks: { PreToolUse: [{ hooks: [handler] }] } });
    expect([
      ...keepingRegisteredScripts(dropping, snapshotOf({ [SETTINGS_FILE]: relative }), TEST_BRAND),
    ]).toEqual([[script, HELD_REASONS.registered]]);
    const local = snapshotOf({ [LOCAL_SETTINGS_FILE]: relative });
    expect([...keepingRegisteredScripts(dropping, local, TEST_BRAND)]).toEqual([
      [script, HELD_REASONS.registeredLocally],
    ]);
  });

  it('keeps nothing when no registration runs a script the plan deletes', () => {
    expect(keepingRegisteredScripts(dropping, snapshotOf(), TEST_BRAND).size).toBe(0);
    const empty = snapshotOf({ [SETTINGS_FILE]: '{}', [LOCAL_SETTINGS_FILE]: '{}' });
    expect(keepingRegisteredScripts(dropping, empty, TEST_BRAND).size).toBe(0);
  });
});

describe('a lock path that differs from a rendered path only in case', () => {
  const tree = treeOf(['AGENTS.md', blockEntry('rules', 'Rules.\n')], ['rule.md', fileEntry('Rule.\n')]);
  const legacy = treeOf(['agents.md', blockEntry('rules', 'Rules.\n')], ['Rule.md', fileEntry('Rule.\n')]);
  const before = planInstall(legacy, snapshotOf(), undefined, CONTEXT);
  const project = applied(snapshotOf(), before);
  const ownable: Ownable = () => true;

  it('is skipped with a reason naming the clash, and keeps its lock entry and its file', () => {
    const plan = planInstall(tree, project, before.lock, { ...CONTEXT, ownable });
    for (const path of ['agents.md', 'Rule.md']) {
      expect(plan.ops.find((op) => op.path === path)).toMatchObject({ kind: 'skip' });
      expect(plan.writes.has(path)).toBe(false);
    }
    expect(plan.ops.find((op) => op.path === 'Rule.md')?.reason).toContain('names the same file as rule.md');
    expect(plan.lock.blocks.get('agents.md')).toEqual(before.lock.blocks.get('agents.md'));
    expect(plan.lock.files.get('Rule.md')).toEqual(before.lock.files.get('Rule.md'));
    const again = planInstall(tree, applied(project, plan), plan.lock, { ...CONTEXT, ownable });
    expect(again.ops.filter((op) => op.kind !== 'skip')).toEqual([]);
  });
});
