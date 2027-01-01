import { describe, expect, it } from 'vitest';
import { UsageError } from '../src/core/errors.js';
import { contentHash } from '../src/core/hash.js';
import { SETTINGS_FILE } from '../src/core/manifest-schema.js';
import { type Plan, planInstall } from '../src/core/plan.js';
import type { PathState } from '../src/core/plan-types.js';
import { planRestore } from '../src/core/restore-plan.js';
import {
  applied,
  blockEntry,
  CONTEXT,
  denyEntry,
  fileEntry,
  opsOf,
  snapshotOf,
  TEST_BRAND,
  textAt,
  treeOf,
} from './plan-fixtures.js';

const SCRIPT = `${TEST_BRAND.hookDir}/guard.mjs`;
const HOOK_KEY = `hooks.PreToolUse ${SCRIPT}`;
const hookEntry = {
  strategy: 'json',
  module: 'm',
  content: `${JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'node', args: [`\${CLAUDE_PROJECT_DIR}/${SCRIPT}`], timeout: 10 }] }] } }, null, 2)}\n`,
  keys: [HOOK_KEY],
} as const;
const TREE = treeOf(
  ['rule.md', fileEntry('Kit rule.\n')],
  ['notes.md', fileEntry('Kit notes.\n', 'create-only')],
  ['AGENTS.md', blockEntry('one', 'One.\n')],
  ['AGENTS.md', blockEntry('two', 'Two.\n')],
  [SETTINGS_FILE, denyEntry(['Bash(rm -rf:*)', 'Read(**/.env)'])],
  [SETTINGS_FILE, { ...hookEntry, keys: [...hookEntry.keys] }],
  [SCRIPT, fileEntry('// guard\n')],
);

// The project after an install, the user's changes, and a plan that recorded their deletions in removed[].
function edited(change: (files: Map<string, PathState>) => void): {
  project: Map<string, PathState>;
  plan: Plan;
} {
  const install = planInstall(TREE, snapshotOf(), undefined, CONTEXT);
  const project = applied(snapshotOf(), install);
  change(project);
  const settled = planInstall(TREE, project, install.lock, CONTEXT);
  return { project: applied(project, settled), plan: settled };
}

function settings(project: ReadonlyMap<string, PathState>): {
  permissions: { deny: string[] };
  hooks?: unknown;
} {
  return JSON.parse(textAt(project, SETTINGS_FILE)) as { permissions: { deny: string[] }; hooks?: unknown };
}

function withSettings(
  project: Map<string, PathState>,
  edit: (value: ReturnType<typeof settings>) => void,
): void {
  const value = settings(project);
  edit(value);
  project.set(SETTINGS_FILE, { kind: 'file', content: JSON.stringify(value, null, 2) });
}

function withoutRm(value: ReturnType<typeof settings>): void {
  value.permissions.deny = value.permissions.deny.filter((rule) => rule !== 'Bash(rm -rf:*)');
}

// The user deletes the kit's `rm -rf` deny rule and every hook registration.
function withoutRmAndHooks(value: ReturnType<typeof settings>): void {
  withoutRm(value);
  delete value.hooks;
}

describe('planRestore (#40, ADR-0014)', () => {
  it('writes back an owned file the user deleted and takes it off removed[], leaving the rest of the lock', () => {
    const { project, plan } = edited((files) => files.delete('rule.md'));
    expect(plan.lock.removed).toEqual([{ path: 'rule.md' }]);
    const restore = planRestore(
      'rule.md',
      { tree: TREE, snapshot: project, lock: plan.lock },
      {
        ...CONTEXT,
        kit: { name: 'acmekit', version: '9.0.0' },
      },
    );
    expect(opsOf(restore)).toEqual(['create rule.md']);
    expect(restore.writes).toEqual(new Map([['rule.md', 'Kit rule.\n']]));
    expect(restore.lock.removed).toEqual([]);
    expect(restore.lock.files.get('rule.md')).toEqual({
      module: 'm',
      strategy: 'owned',
      base: contentHash('Kit rule.\n'),
    });
    expect({ ...restore.lock, files: undefined, removed: undefined }).toEqual({
      ...plan.lock,
      files: undefined,
      removed: undefined,
    });
    expect(restore.blobs.get(contentHash('Kit rule.\n'))).toBe('Kit rule.\n');
    expect(restore.expected).toEqual(new Map([['rule.md', null]]));
  });

  it('refuses an owned file the user changed, and says to move it first', () => {
    const { project, plan } = edited((files) => files.set('rule.md', { kind: 'file', content: 'Mine.\n' }));
    expect(() => planRestore('rule.md', { tree: TREE, snapshot: project, lock: plan.lock }, CONTEXT)).toThrow(
      UsageError,
    );
    expect(() => planRestore('rule.md', { tree: TREE, snapshot: project, lock: plan.lock }, CONTEXT)).toThrow(
      /move or delete rule\.md first/,
    );
  });

  it('rewrites a create-only doc whole, even one the user changed', () => {
    const { project, plan } = edited((files) => files.set('notes.md', { kind: 'file', content: 'Mine.\n' }));
    const restore = planRestore('notes.md', { tree: TREE, snapshot: project, lock: plan.lock }, CONTEXT);
    expect(opsOf(restore)).toEqual(['create notes.md']);
    expect(restore.writes.get('notes.md')).toBe('Kit notes.\n');
  });

  it('puts back only the blocks the user deleted, every other byte as it is', () => {
    const { project, plan } = edited((files) => {
      const agents = textAt(files, 'AGENTS.md');
      const cut = agents.replace(/<!-- acmekit:begin one -->[\s\S]*?<!-- acmekit:end one -->\n/, '');
      files.set('AGENTS.md', { kind: 'file', content: `# Mine\n${cut.replace('Two.', 'My two.')}` });
    });
    expect(plan.lock.removed).toEqual([{ path: 'AGENTS.md', blockId: 'one' }]);
    const restore = planRestore('AGENTS.md', { tree: TREE, snapshot: project, lock: plan.lock }, CONTEXT);
    expect(opsOf(restore)).toEqual(['insertBlock AGENTS.md#one']);
    const text = restore.writes.get('AGENTS.md') ?? '';
    expect(text).toContain('One.');
    expect(text).toContain('# Mine\n');
    expect(text).toContain('My two.');
    expect(restore.lock.removed).toEqual([]);
    expect(restore.lock.blocks.get('AGENTS.md')?.get('two')).toEqual(
      plan.lock.blocks.get('AGENTS.md')?.get('two'),
    );
  });

  it('puts back a deleted kit entry, and a deleted hook only while its script is the kit’s', () => {
    const { project, plan } = edited((files) => {
      withSettings(files, withoutRmAndHooks);
      files.set(SCRIPT, { kind: 'file', content: '// my guard\n' });
    });
    const restore = planRestore(SETTINGS_FILE, { tree: TREE, snapshot: project, lock: plan.lock }, CONTEXT);
    expect(opsOf(restore)).toEqual([
      `mergeJson ${SETTINGS_FILE}#permissions.deny Bash(rm -rf:*)`,
      `skip ${SETTINGS_FILE}#${HOOK_KEY}`,
    ]);
    const after = settings(applied(project, restore));
    expect(after.permissions.deny).toContain('Bash(rm -rf:*)');
    expect(after.hooks).toBeUndefined();
    expect(restore.lock.removed).toEqual([]);
    const owned = (lock: Plan['lock']): string | undefined => lock.json.get(SETTINGS_FILE)?.get(HOOK_KEY);
    expect(owned(restore.lock)).toBe(owned(plan.lock));
  });

  it('leaves the registration of a script the user changed while another entry comes back', () => {
    const { project, plan } = edited((files) => {
      withSettings(files, withoutRm);
      files.set(SCRIPT, { kind: 'file', content: '// my guard\n' });
    });
    const restore = planRestore(SETTINGS_FILE, { tree: TREE, snapshot: project, lock: plan.lock }, CONTEXT);
    const after = settings(applied(project, restore));
    expect(after.permissions.deny).toContain('Bash(rm -rf:*)');
    expect(after.hooks).toEqual(settings(project).hooks);
    expect(restore.lock.json.get(SETTINGS_FILE)?.get(HOOK_KEY)).toBe(
      plan.lock.json.get(SETTINGS_FILE)?.get(HOOK_KEY),
    );
  });

  it('reads a byte-order mark only at the start, so a rule holding U+FEFF elsewhere is not the kit’s', () => {
    const mark = String.fromCodePoint(0xfeff);
    const marked = (rule: string): string => (rule === 'Bash(rm -rf:*)' ? `Bash(rm -rf${mark}:*)` : rule);
    const { project, plan } = edited((files) => {
      withSettings(files, (value) => {
        value.permissions.deny = value.permissions.deny.map(marked);
      });
    });
    const restore = planRestore(SETTINGS_FILE, { tree: TREE, snapshot: project, lock: plan.lock }, CONTEXT);
    expect(opsOf(restore)).toContain(`mergeJson ${SETTINGS_FILE}#permissions.deny Bash(rm -rf:*)`);
    expect(settings(applied(project, restore)).permissions.deny).toContain(`Bash(rm -rf${mark}:*)`);
  });

  it('says nothing is left to restore when the user deleted nothing there', () => {
    const { project, plan } = edited(() => undefined);
    const restore = planRestore('AGENTS.md', { tree: TREE, snapshot: project, lock: plan.lock }, CONTEXT);
    expect(restore.ops.map((op) => op.kind)).toEqual(['skip']);
    expect(restore.writes.size).toBe(0);
  });

  it.each([
    ['a path the config does not render', 'docs/other.md', 'no path the kit writes'],
    ['an unsafe path', '../outside.md', '..'],
  ])('refuses %s', (_name, path, problem) => {
    const { project, plan } = edited(() => undefined);
    expect(() => planRestore(path, { tree: TREE, snapshot: project, lock: plan.lock }, CONTEXT)).toThrow(
      problem,
    );
  });

  it('refuses a symlink, which the kit never writes through', () => {
    const { project, plan } = edited((files) => files.set('rule.md', { kind: 'symlink' }));
    expect(() => planRestore('rule.md', { tree: TREE, snapshot: project, lock: plan.lock }, CONTEXT)).toThrow(
      /symlink/,
    );
  });
});
