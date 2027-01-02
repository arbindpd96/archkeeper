import { describe, expect, it } from 'vitest';
import { PathSafetyError } from '../src/core/errors.js';
import type { Lock } from '../src/core/lock.js';
import { planInstall } from '../src/core/plan.js';
import type { Ownable, PathState } from '../src/core/plan-types.js';
import type { RenderedEntry } from '../src/core/render-tree.js';
import { compareText } from '../src/core/text.js';
import { UNINSTALL_REASONS as WHY } from '../src/core/uninstall-outcome.js';
import {
  foldersOfKitFiles,
  planUninstall,
  type UninstallContext,
  type UninstallInput,
} from '../src/core/uninstall-plan.js';
import {
  applied,
  blockEntry,
  CONTEXT,
  fileEntry,
  ownedBy,
  OWNS_ALL,
  snapshotOf,
  TEST_BRAND,
  textAt,
  treeOf,
} from './plan-fixtures.js';

const GUARD = `${TEST_BRAND.hookDir}/guard.mjs`;
const WHY_SKILL = '.claude/skills/why/SKILL.md';
const SETTINGS = '.claude/settings.json';
const SIDECAR = TEST_BRAND.sidecarSuffix;
const hookGroup = {
  matcher: 'Bash',
  hooks: [{ type: 'command', command: 'node', args: [`\${CLAUDE_PROJECT_DIR}/${GUARD}`], timeout: 10 }],
};

function settingsEntry(rules: readonly string[]): RenderedEntry {
  const content = `${JSON.stringify({ hooks: { PreToolUse: [hookGroup] }, permissions: { deny: rules } }, null, 2)}\n`;
  const keys = [`hooks.PreToolUse ${GUARD}`, ...rules.map((rule) => `permissions.deny ${rule}`)];
  return { strategy: 'json', module: 'm', content, keys: keys.sort(compareText) };
}

function kit(version: 1 | 2 = 1): ReturnType<typeof treeOf> {
  return treeOf(
    ['AGENTS.md', blockEntry('rules', `\nKit rules v${String(version)}.\n\n`)],
    ['CLAUDE.md', blockEntry('agents-import', '\n@AGENTS.md\n\n')],
    [GUARD, fileEntry('export {};\n')],
    [WHY_SKILL, fileEntry(`# Why v${String(version)}\n`)],
    ['docs/decisions.md', fileEntry('# Decisions\n', 'create-only')],
    [SETTINGS, settingsEntry(['Bash(rm -rf:*)', 'Read(**/.env.*)'])],
  );
}

interface Installed {
  readonly lock: Lock;
  readonly snapshot: Map<string, PathState>;
}

function installed(files: Readonly<Record<string, string>> = {}): Installed {
  const start = snapshotOf(files);
  const plan = planInstall(kit(), start, undefined, CONTEXT);
  return { lock: plan.lock, snapshot: applied(start, plan) };
}

// The user edits files after init, then a later kit changes the why skill and the rules block, which writes sidecars.
function updated(project: Installed, edits: Readonly<Record<string, string>>): Installed {
  const edited = new Map([...project.snapshot, ...snapshotOf(edits)]);
  const plan = planInstall(kit(2), edited, project.lock, CONTEXT);
  return { lock: plan.lock, snapshot: applied(edited, plan) };
}

function uninstall(
  project: Installed,
  input: Partial<UninstallInput> = {},
  context: Partial<UninstallContext> = {},
): { plan: ReturnType<typeof planUninstall>; after: Map<string, PathState> } {
  const full = { lock: project.lock, snapshot: project.snapshot, state: [], folders: [], ...input };
  const plan = planUninstall(full, { ownership: OWNS_ALL, brand: TEST_BRAND, ...context });
  return { plan, after: applied(project.snapshot, plan) };
}

function keptOf(plan: ReturnType<typeof planUninstall>): string[] {
  return plan.kept.map(
    (kept) => `${kept.path}${kept.entry === undefined ? '' : ` ${kept.entry}`}: ${kept.reason}`,
  );
}

describe('planUninstall (#41, ADR-0014)', () => {
  it('removes every file, block and entry the kit wrote and the user left unchanged, and files that held only them', () => {
    const { plan, after } = uninstall(installed());
    expect([...after.keys()]).toEqual([]);
    expect(plan.kept).toEqual([]);
    expect(plan.lockText).toBeNull();
    expect(plan.ops.filter((op) => op.kind !== 'delete')).toEqual([]);
  });

  it("takes the kit's blocks out of the user's files, so they come back byte for byte", () => {
    const user = {
      'CLAUDE.md': '# Team\r\n\r\nRun make test.\r\n',
      'AGENTS.md': '# Team\n\nNo card numbers.\n',
    };
    const { after } = uninstall(installed(user));
    expect([textAt(after, 'CLAUDE.md'), textAt(after, 'AGENTS.md')]).toEqual([
      user['CLAUDE.md'],
      user['AGENTS.md'],
    ]);
  });

  it('keeps and lists what the user changed: an owned file, a block, a kit entry and a doc', () => {
    const project = installed();
    const edits = {
      [WHY_SKILL]: '# Why\n\nAsk Ada.\n',
      'docs/decisions.md': '# Decisions\n\n- We chose Postgres.\n',
      'AGENTS.md': textAt(project.snapshot, 'AGENTS.md').replace('Kit rules v1.', 'Our rules.'),
      [SETTINGS]: textAt(project.snapshot, SETTINGS).replace('"timeout": 10', '"timeout": 20'),
    };
    const { plan, after } = uninstall({
      ...project,
      snapshot: new Map([...project.snapshot, ...snapshotOf(edits)]),
    });
    expect(keptOf(plan)).toEqual(
      [
        `${SETTINGS} hooks.PreToolUse ${GUARD}: ${WHY.changed}`,
        `${WHY_SKILL}: ${WHY.changed}`,
        `${GUARD}: ${WHY.registered}`,
        `AGENTS.md rules: ${WHY.changed}`,
        `docs/decisions.md: ${WHY.changedDoc}`,
      ].sort(compareText),
    );
    for (const [path, text] of Object.entries(edits)) {
      if (path !== SETTINGS) expect(textAt(after, path)).toBe(text);
    }
    expect(JSON.parse(textAt(after, SETTINGS))).toEqual({
      hooks: { PreToolUse: [{ ...hookGroup, hooks: [{ ...hookGroup.hooks[0], timeout: 20 }] }] },
    });
    expect(after.has(GUARD)).toBe(true);
  });

  it('removes what the user changed with force, but never a doc, a file the kit never wrote or text outside blocks', () => {
    const project = installed({ [WHY_SKILL]: '# My own why\n' });
    const edits = {
      'docs/decisions.md': '# Decisions\n\n- We chose Postgres.\n',
      'AGENTS.md': `Mine.\n\n${textAt(project.snapshot, 'AGENTS.md').replace('Kit rules v1.', 'Our rules.')}`,
      [SETTINGS]: textAt(project.snapshot, SETTINGS).replace('"timeout": 10', '"timeout": 20'),
    };
    const edited = { ...project, snapshot: new Map([...project.snapshot, ...snapshotOf(edits)]) };
    const { plan, after } = uninstall(edited, {}, { force: true });
    expect(keptOf(plan)).toEqual([
      `${WHY_SKILL}: ${WHY.neverWritten}`,
      `docs/decisions.md: ${WHY.changedDoc}`,
    ]);
    expect(textAt(after, 'AGENTS.md')).toBe('Mine.\n');
    expect([after.has(SETTINGS), after.has(GUARD), after.has(`${WHY_SKILL}${SIDECAR}`)]).toEqual([
      false,
      false,
      false,
    ]);
    expect(plan.ops).toContainEqual({
      kind: 'delete',
      path: 'AGENTS.md',
      entry: 'rules',
      reason: WHY.forced,
    });
  });

  it('deletes the sidecars that hold the pending kit version, and keeps and lists the ones the user edited', () => {
    const before = installed();
    const agents = textAt(before.snapshot, 'AGENTS.md').replace('Kit rules v1.', 'Our rules.');
    const project = updated(before, { [WHY_SKILL]: '# Why\n\nAsk Ada.\n', 'AGENTS.md': agents });
    expect([...project.snapshot.keys()]).toEqual(
      expect.arrayContaining([`${WHY_SKILL}${SIDECAR}`, `AGENTS.md${SIDECAR}`]),
    );
    expect(uninstall(project).after.has(`AGENTS.md${SIDECAR}`)).toBe(false);
    expect(uninstall(project).after.has(`${WHY_SKILL}${SIDECAR}`)).toBe(false);
    const edits = snapshotOf({
      [`${WHY_SKILL}${SIDECAR}`]: '# Why v2, my notes\n',
      [`AGENTS.md${SIDECAR}`]: 'mine\n',
    });
    const { plan, after } = uninstall({ ...project, snapshot: new Map([...project.snapshot, ...edits]) });
    expect(keptOf(plan)).toEqual(
      expect.arrayContaining([
        `${WHY_SKILL}${SIDECAR}: ${WHY.sidecar}`,
        `AGENTS.md${SIDECAR}: ${WHY.sidecar}`,
      ]),
    );
    expect(textAt(after, `AGENTS.md${SIDECAR}`)).toBe('mine\n');
  });

  it('leaves alone and lists the lock entries no manifest could own, files, blocks and entries alike', () => {
    const project = installed();
    const ownable: Ownable = (path, entry) =>
      path !== GUARD && entry !== 'rules' && entry !== 'permissions.deny Bash(rm -rf:*)';
    const { plan, after } = uninstall(project, {}, { ownership: ownedBy(ownable) });
    expect(keptOf(plan)).toEqual([
      `${GUARD}: ${WHY.left}`,
      `${SETTINGS} permissions.deny Bash(rm -rf:*): ${WHY.left}`,
      `AGENTS.md rules: ${WHY.left}`,
    ]);
    expect(textAt(after, GUARD)).toBe(textAt(project.snapshot, GUARD));
    expect(textAt(after, 'AGENTS.md')).toBe(textAt(project.snapshot, 'AGENTS.md'));
    expect(JSON.parse(textAt(after, SETTINGS))).toEqual({ permissions: { deny: ['Bash(rm -rf:*)'] } });
  });

  it("keeps a bundle that a user's own registration runs, even with force", () => {
    const project = installed();
    const mine = {
      matcher: 'Edit',
      hooks: [{ type: 'command', command: 'node', args: hookGroup.hooks[0]?.args }],
    };
    const settings = `${JSON.stringify({ hooks: { PreToolUse: [hookGroup], PostToolUse: [mine] } }, null, 2)}\n`;
    const edited = {
      ...project,
      snapshot: new Map([...project.snapshot, ...snapshotOf({ [SETTINGS]: settings })]),
    };
    const { plan, after } = uninstall(edited, {}, { force: true });
    expect(keptOf(plan)).toEqual([`${GUARD}: ${WHY.registered}`]);
    expect(JSON.parse(textAt(after, SETTINGS))).toEqual({ hooks: { PostToolUse: [mine] } });
  });

  it('deletes the state folder but its backups, its ignore file and the lock, and lists files the user added to kit folders', () => {
    const state = [
      'config.json',
      'base/ab',
      'local/active-feature',
      'local/.gitignore',
      'local/backup/r/manifest.json',
      'lock.json',
    ];
    const mine = `${TEST_BRAND.hookDir}/mine.mjs`;
    const { plan } = uninstall(installed(), {
      state: state.map((name) => `${TEST_BRAND.stateDir}/${name}`),
      folders: [GUARD, mine],
    });
    const deleted = [...plan.writes].filter(
      ([path, text]) => text === null && path.startsWith(TEST_BRAND.stateDir),
    );
    expect(deleted.map(([path]) => path.slice(TEST_BRAND.stateDir.length + 1))).toEqual([
      'base/ab',
      'config.json',
      'local/active-feature',
    ]);
    expect(keptOf(plan)).toEqual([`${mine}: ${WHY.added}`]);
  });

  it('keeps the blocks of a file whose own imports would change once their lines are out, with why (#41)', () => {
    const project = installed({ 'AGENTS.md': '[rules]:\n' });
    const agents = `${textAt(project.snapshot, 'AGENTS.md')}@docs/notes.md\n`;
    const edited = {
      ...project,
      snapshot: new Map([...project.snapshot, ...snapshotOf({ 'AGENTS.md': agents })]),
    };
    const { plan, after } = uninstall(edited);
    expect(textAt(after, 'AGENTS.md')).toBe(agents);
    expect(plan.kept).toEqual([
      { path: 'AGENTS.md', entry: 'rules', reason: expect.stringContaining('no longer import') as string },
    ]);
  });

  it("never deletes a user's empty file that a lock entry no module could own names, blocks and JSON alike", () => {
    const project = installed();
    const blocks = new Map(project.lock.blocks).set('src/pkg/__init__.py', new Map([['x', { base: null }]]));
    const json = new Map(project.lock.json).set('package.json', new Map([['mcpServers x', 'a'.repeat(64)]]));
    const files = { 'src/pkg/__init__.py': '', 'package.json': '{}\n' };
    const snapshot = new Map([...project.snapshot, ...snapshotOf(files)]);
    const ownable: Ownable = (path) => !(path in files);
    const { after } = uninstall(
      { lock: { ...project.lock, blocks, json }, snapshot },
      {},
      { ownership: ownedBy(ownable) },
    );
    expect(Object.keys(files).map((path) => textAt(after, path))).toEqual(Object.values(files));
  });

  it('refuses a lock that names a path in the state folder, as every plan does', () => {
    const project = installed();
    const entry = { module: 'm', strategy: 'owned', base: null } as const;
    const files = new Map(project.lock.files).set(`${TEST_BRAND.stateDir}/config.json`, entry);
    expect(() => uninstall({ ...project, lock: { ...project.lock, files } })).toThrow(PathSafetyError);
  });

  it("names the folders of the kit's own files, where a file the user added is listed", () => {
    const { lock } = installed({ [WHY_SKILL]: '# My own why\n' });
    expect(foldersOfKitFiles(lock, OWNS_ALL)).toEqual([TEST_BRAND.hookDir]);
    expect(foldersOfKitFiles(installed().lock, OWNS_ALL)).toEqual([TEST_BRAND.hookDir, '.claude/skills/why']);
  });
});
