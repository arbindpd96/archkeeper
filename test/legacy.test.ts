import { parse } from 'jsonc-parser';
import { describe, expect, it } from 'vitest';
import { slugNames } from '../src/core/brand.js';
import { currentName, migrateLegacy, withCurrentMarkers } from '../src/core/legacy.js';
import { loadModule } from '../src/core/loader.js';
import { SETTINGS_FILE } from '../src/core/manifest-schema.js';
import { catalogOwnership } from '../src/core/ownable.js';
import { planInstall, stateHash } from '../src/core/plan.js';
import type { PathState } from '../src/core/plan-types.js';
import { render } from '../src/core/render.js';
import { planUpdate } from '../src/core/update-plan.js';
import { memoryReader, plainManifest } from './kit-fixtures.js';
import { applied, opsOf, snapshotOf, TEST_BRAND, TEST_KIT, textAt } from './plan-fixtures.js';

const OLD = Object.freeze({ ...TEST_BRAND, ...slugNames('oldkit'), legacySlugs: Object.freeze([]) });
const MANIFEST = plainManifest('legacy', {
  presets: ['small', 'medium', 'full'],
  files: [
    { to: 'AGENTS.md', strategy: 'blocks', target: 'project' },
    { from: 'style.md', to: '{{brand.rulesDir}}/style.md', strategy: 'owned', target: 'project' },
    { to: '.claude/settings.json', strategy: 'json', target: 'project' },
  ],
  blocks: [{ file: 'AGENTS.md', id: 'rules', template: 'rules.md' }],
  hooks: [{ event: 'PreToolUse', matcher: 'Bash', script: 'dist/hooks/guard.mjs', timeout: 10 }],
  permissions: { deny: ['Bash(rm -rf:*)'] },
});
const KIT = loadModule(
  'legacy',
  memoryReader({
    'modules/legacy/module.json': JSON.stringify(MANIFEST),
    'modules/legacy/files/rules.md': 'Kit rules.\n',
    'modules/legacy/files/style.md': 'Kit style.\n',
    'dist/hooks/guard.mjs': '// guard\n',
  }),
);
const OWNERSHIP = catalogOwnership([KIT.manifest], TEST_BRAND);
const OWNABLE = OWNERSHIP.owns;
const CURRENT = { kit: TEST_KIT, modules: ['legacy'], brand: TEST_BRAND };
const STYLE = '.claude/rules/oldkit/style.md';

// A project the kit set up under its old name, with the user's own style rules met on first contact.
function legacyProject(): {
  lock: ReturnType<typeof planInstall>['lock'];
  files: Map<string, { kind: 'file'; content: string }>;
} {
  const start = snapshotOf({ [STYLE]: 'My style.\n' });
  const tree = render([KIT], { stack: ['ts'] }, OLD);
  const plan = planInstall(tree, start, undefined, { ...CURRENT, brand: OLD });
  const files = applied(start, plan) as Map<string, { kind: 'file'; content: string }>;
  const settings = textAt(files, SETTINGS_FILE).replace('"timeout": 10', '"timeout": 20');
  files.set(SETTINGS_FILE, { kind: 'file', content: settings });
  for (const [path, content] of Object.entries({
    '.oldkit/lock.json': plan.lockText,
    '.oldkit/config.json': '{ "version": 1, "preset": "small" }\n',
    '.claude/hooks/oldkit/mine.mjs': '// mine\n',
  })) {
    files.set(path, { kind: 'file', content });
  }
  return { lock: plan.lock, files };
}

function migrated(): ReturnType<typeof migrateLegacy> {
  const { lock, files } = legacyProject();
  const listed = [...files.keys()].filter((path) =>
    /^(\.oldkit|\.claude\/(hooks|rules)\/oldkit)\//.test(path),
  );
  return migrateLegacy({ lock, snapshot: files, files: listed, ownable: OWNABLE, brand: TEST_BRAND });
}

const GUARD = '.claude/hooks/acmekit/guard.mjs';

interface Hooks {
  hooks: { PreToolUse: { matcher?: string; hooks: { type?: string; command?: string; args: string[] }[] }[] };
}

// The settings with a group of the user's that runs the legacy guard bundle too, put before the kit's.
function withUserGroup(settings: string): string {
  const value = JSON.parse(settings) as Hooks;
  const args = ['${CLAUDE_PROJECT_DIR}/.claude/hooks/oldkit/guard.mjs', '--mine'];
  value.hooks.PreToolUse.unshift({ matcher: 'Bash', hooks: [{ type: 'command', command: 'node', args }] });
  return `${JSON.stringify(value, null, 2)}\n`;
}

function migrateWith(
  files: ReadonlyMap<string, PathState>,
  lock = legacyProject().lock,
): ReturnType<typeof migrateLegacy> {
  return migrateLegacy({ lock, snapshot: files, files: [], ownable: OWNABLE, brand: TEST_BRAND });
}

describe('legacy names (ADR-0012)', () => {
  it.each([
    ['.claude/hooks/oldkit/guard.mjs', '.claude/hooks/acmekit/guard.mjs'],
    ['.oldkit/base/abc', '.acmekit/base/abc'],
    ['.claude/rules/oldkit/style.md.oldkit-new', '.claude/rules/acmekit/style.md.acmekit-new'],
    ['CLAUDE.md.oldkit-new', 'CLAUDE.md.acmekit-new'],
    ['.claude/hooks/oldkitten/x.mjs', '.claude/hooks/oldkitten/x.mjs'],
  ])('names %s %s now', (legacy, current) => {
    expect(currentName(legacy, TEST_BRAND)).toBe(current);
  });

  it('renames only the prefix of each legacy marker, keeping every other byte', () => {
    const text = '# Notes\r\n<!-- oldkit:begin rules -->\r\nKit.\r\n<!-- oldkit:end rules -->\r\n';
    expect(withCurrentMarkers('AGENTS.md', text, TEST_BRAND)).toBe(text.replaceAll('oldkit:', 'acmekit:'));
  });
});

describe('migrateLegacy (#40, ADR-0012)', () => {
  it('names every path, hook key and removal the kit could own as it is called now', () => {
    const { lock } = migrated();
    expect([...(lock?.files.keys() ?? [])].sort()).toEqual([
      '.claude/hooks/acmekit/guard.mjs',
      '.claude/rules/acmekit/style.md',
    ]);
    expect([...(lock?.json.get(SETTINGS_FILE)?.keys() ?? [])].sort()).toEqual([
      '$schema',
      'hooks.PreToolUse .claude/hooks/acmekit/guard.mjs',
      'permissions.deny Bash(rm -rf:*)',
    ]);
  });

  it('rewrites the legacy markers and the kit hook script path, keeping what the user changed', () => {
    const { rewrites } = migrated();
    expect(rewrites.get('AGENTS.md')).toContain(
      '<!-- acmekit:begin rules -->\n\nKit rules.\n\n<!-- acmekit:end rules -->',
    );
    const settings = rewrites.get(SETTINGS_FILE) ?? '';
    expect(settings).toContain('${CLAUDE_PROJECT_DIR}/.claude/hooks/acmekit/guard.mjs');
    expect(settings).not.toContain('oldkit');
    expect(settings).toContain('"timeout": 20');
  });

  it('moves the state folder and the files the lock lists with their sidecars, and leaves the user file', () => {
    const { moves, left } = migrated();
    expect(moves).toEqual(
      expect.arrayContaining([
        { from: '.claude/hooks/oldkit/guard.mjs', to: '.claude/hooks/acmekit/guard.mjs' },
        { from: STYLE, to: '.claude/rules/acmekit/style.md' },
        { from: `${STYLE}.oldkit-new`, to: '.claude/rules/acmekit/style.md.acmekit-new' },
        { from: '.oldkit/config.json', to: '.acmekit/config.json' },
        { from: '.oldkit/lock.json', to: '.acmekit/lock.json' },
      ]),
    );
    expect(left).toEqual([{ path: '.claude/hooks/oldkit/mine.mjs', why: 'file' }]);
  });

  it('leaves a project the current kit plans to change only where the state folder is named', () => {
    const migration = migrated();
    const tree = render([KIT], { stack: ['ts'] }, TEST_BRAND);
    const plan = planInstall(tree, migration.snapshot, migration.lock, { ...CURRENT, ownership: OWNERSHIP });
    expect(opsOf(plan).filter((op) => !op.startsWith('skip'))).toEqual([
      'replaceBlock .gitattributes#base-blobs',
    ]);
  });

  it('names a removal the kit could own as it is called now, and leaves any other one as it is', () => {
    const { lock, files } = legacyProject();
    const removed = [
      { path: SETTINGS_FILE, key: 'hooks.PreToolUse .claude/hooks/oldkit/guard.mjs' },
      { path: '.claude/hooks/oldkit/mine.mjs' },
    ];
    const migration = migrateLegacy({
      lock: { ...lock, removed },
      snapshot: files,
      files: [],
      ownable: OWNABLE,
      brand: TEST_BRAND,
    });
    expect(migration.lock?.removed).toEqual([
      { path: SETTINGS_FILE, key: 'hooks.PreToolUse .claude/hooks/acmekit/guard.mjs' },
      { path: '.claude/hooks/oldkit/mine.mjs' },
    ]);
  });

  it('leaves a legacy sidecar the user edited where it is, and lists it', () => {
    const { lock, files } = legacyProject();
    files.set(`${STYLE}.oldkit-new`, { kind: 'file', content: 'Kit style, and my notes.\n' });
    const migration = migrateLegacy({
      lock,
      snapshot: files,
      files: [],
      ownable: OWNABLE,
      brand: TEST_BRAND,
    });
    expect(migration.left).toEqual([{ path: `${STYLE}.oldkit-new`, why: 'sidecar' }]);
    expect(migration.moves.map((move) => move.from)).not.toContain(`${STYLE}.oldkit-new`);
  });

  it('leaves a kit file that is now a symlink where it is, and lists it, since the apply never moves one', () => {
    const { lock, files } = legacyProject();
    const linked = new Map<string, PathState>(files).set('.claude/hooks/oldkit/guard.mjs', {
      kind: 'symlink',
    });
    const migration = migrateLegacy({
      lock,
      snapshot: linked,
      files: [],
      ownable: OWNABLE,
      brand: TEST_BRAND,
    });
    expect(migration.moves.map((move) => move.from)).not.toContain('.claude/hooks/oldkit/guard.mjs');
    expect(migration.left).toContainEqual({ path: '.claude/hooks/oldkit/guard.mjs', why: 'link' });
  });

  it("moves the kit's blocks sidecar beside a symlinked blocks file, its markers renamed", () => {
    const start = new Map([['AGENTS.md', { kind: 'symlink' } as const]]);
    const tree = render([KIT], { stack: ['ts'] }, OLD);
    const plan = planInstall(tree, start, undefined, { ...CURRENT, brand: OLD });
    const files = applied(start, plan);
    expect(textAt(files, 'AGENTS.md.oldkit-new')).toContain('<!-- oldkit:begin rules -->');
    const migration = migrateLegacy({
      lock: plan.lock,
      snapshot: files,
      files: [],
      ownable: OWNABLE,
      brand: TEST_BRAND,
    });
    expect(migration.moves).toContainEqual({ from: 'AGENTS.md.oldkit-new', to: 'AGENTS.md.acmekit-new' });
    expect(migration.rewrites.get('AGENTS.md.acmekit-new')).toContain('<!-- acmekit:begin rules -->');
    expect(migration.left).toEqual([]);
  });

  it("moves only the kit's own registration when a user's group that runs the legacy bundle comes first", () => {
    const { files } = legacyProject();
    const settings = withUserGroup(textAt(files, SETTINGS_FILE).replace('"timeout": 20', '"timeout": 10'));
    const migration = migrateWith(files.set(SETTINGS_FILE, { kind: 'file', content: settings }));
    const groups = (parse(migration.rewrites.get(SETTINGS_FILE) ?? '') as Hooks).hooks.PreToolUse;
    expect(groups.map((group) => group.hooks[0]?.args)).toEqual([
      ['${CLAUDE_PROJECT_DIR}/.claude/hooks/oldkit/guard.mjs', '--mine'],
      ['${CLAUDE_PROJECT_DIR}/.claude/hooks/acmekit/guard.mjs'],
    ]);
    const tree = render([KIT], { stack: ['ts'] }, TEST_BRAND);
    const plan = planInstall(tree, migration.snapshot, migration.lock, { ...CURRENT, ownership: OWNERSHIP });
    expect(plan.ops.find((op) => op.entry === `hooks.PreToolUse ${GUARD}`)?.reason).toBe('unchanged');
  });

  it('moves no group, and keeps the legacy key, while several run the bundle and none is as the kit wrote it', () => {
    const { lock, files } = legacyProject();
    const settings = withUserGroup(textAt(files, SETTINGS_FILE));
    const migration = migrateWith(files.set(SETTINGS_FILE, { kind: 'file', content: settings }));
    expect(migration.rewrites.has(SETTINGS_FILE)).toBe(false);
    const legacyKey = 'hooks.PreToolUse .claude/hooks/oldkit/guard.mjs';
    expect(migration.lock?.json.get(SETTINGS_FILE)?.get(legacyKey)).toBe(
      lock.json.get(SETTINGS_FILE)?.get(legacyKey),
    );
  });

  it('renames no marker in a file the lock lists but no module could own a block of', () => {
    const { lock, files } = legacyProject();
    const notes = '# Notes\n<!-- oldkit:begin rules -->\nQuoted.\n<!-- oldkit:end rules -->\n';
    files.set('docs/notes.md', { kind: 'file', content: notes });
    const blocks = new Map(lock.blocks).set('docs/notes.md', new Map([['rules', { base: null }]]));
    const migration = migrateWith(files, { ...lock, blocks });
    expect(migration.rewrites.has('docs/notes.md')).toBe(false);
    expect(migration.rewrites.has('AGENTS.md')).toBe(true);
  });

  it('changes nothing for a brand with no legacy slug', () => {
    const { lock, files } = legacyProject();
    const migration = migrateLegacy({ lock, snapshot: files, files: [], ownable: OWNABLE, brand: OLD });
    expect([migration.lock, migration.snapshot, migration.moves]).toEqual([lock, files, []]);
  });
});

describe('planUpdate of a legacy install (#40)', () => {
  const { lock, files } = legacyProject();
  const legacyFiles = [...files.keys()].filter((path) =>
    /^(\.oldkit|\.claude\/(hooks|rules)\/oldkit)\//.test(path),
  );
  const tree = render([KIT], { stack: ['ts'] }, TEST_BRAND);
  const plan = planUpdate({ tree, snapshot: files, lock, ownership: OWNERSHIP, legacyFiles }, CURRENT);
  const after = applied(files, plan);

  it('moves the files, writes the renamed markers and hook paths, and takes the legacy lock away', () => {
    expect(plan.moves).toContainEqual({
      from: '.claude/hooks/oldkit/guard.mjs',
      to: '.claude/hooks/acmekit/guard.mjs',
    });
    expect(plan.writes.get('.oldkit/lock.json')).toBeNull();
    for (const path of ['AGENTS.md', SETTINGS_FILE, '.gitattributes']) {
      expect(textAt(after, path)).not.toContain('oldkit');
    }
    expect(textAt(after, '.claude/hooks/acmekit/guard.mjs')).toBe('// guard\n');
    expect(plan.left).toEqual([{ path: '.claude/hooks/oldkit/mine.mjs', why: 'file' }]);
    expect(plan.expected.get('AGENTS.md')).toBe(stateHash(files.get('AGENTS.md')));
  });

  it('plans only skips when it runs again under the current names', () => {
    const again = planUpdate({ tree, snapshot: after, lock: plan.lock, ownership: OWNERSHIP }, CURRENT);
    expect(again.ops.filter((op) => op.kind !== 'skip')).toEqual([]);
    expect([again.writes.size, again.moves.length]).toEqual([0, 0]);
  });
});
