import { renameSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { claudePlugins } from '../src/cli/compose-install.js';
import { BRAND } from '../src/core/brand.js';
import type { DoctorFinding } from '../src/core/doctor/finding.js';
import { contentHash } from '../src/core/hash.js';
import { pluginCommands, pluginRepository, skillsPluginId } from '../src/core/skill-delivery.js';
import { memoryStop } from '../src/hooks/runtime/memory/memory-stop.js';
import { sessionStart } from '../src/hooks/runtime/memory/session-start.js';
import { CONFIG, editLock, installAt, installed, type InstallSetup, WHY } from './doctor-install-helpers.js';
import { canSymlink, realTemp, stubEnv, tempDir, tempRepo, writeFiles } from './helpers.js';
import { blockReason, memoryText, setModified } from './hook-helpers.js';
import { runInit } from './init-helpers.js';
import { edit } from './update-helpers.js';

const ID = skillsPluginId(BRAND);
const SKILL_FILES = ['adr', 'doctor-fix', 'handoff', 'new-feature', 'resolve', 'update-map', 'why'].map(
  (skill) => `.claude/skills/${skill}/SKILL.md`,
);
const TO_PLUGIN = ['--yes', '--skills', 'plugin'];
type Plugin = NonNullable<InstallSetup['plugin']>;
const pluginAt =
  (version?: string): Plugin =>
  (id) =>
    id === ID ? { scope: 'user', version } : undefined;

function duplicates(dir: string, plugin = pluginAt(), setup: InstallSetup = {}): DoctorFinding[] {
  return installAt(dir, { ...setup, plugin }).findings.filter(({ id }) => id === 'INS-16');
}

describe('INS-16: a skill that Claude Code has twice (ADR-0016)', () => {
  it('names each skill of the project as both, with the fix, once the plugin is installed', async () => {
    const dir = await installed();
    const found = duplicates(dir);
    expect(found.map(({ file }) => file).sort()).toEqual(SKILL_FILES);
    const why = found.find(({ file }) => file === WHY);
    expect(why).toMatchObject({ severity: 'warn', local: true });
    expect(why?.problem).toContain(`as /why and as /${BRAND.pluginName}:why`);
    expect(why?.why).toContain('A plugin you turned off counts');
    expect(why?.why).toContain(`comes from ${pluginRepository(BRAND)} on GitHub`);
    expect(why?.fix).toMatch(
      /^run claude plugin uninstall \S+ --scope user, or npx .+ init --skills plugin, which changes the project for everyone/u,
    );
  });

  it('counts no skill the kit could not have written, whatever the lock claims', async () => {
    const dir = await installed();
    const mine = '.claude/skills/mine/SKILL.md';
    writeFiles(dir, { [mine]: 'Mine.\n' });
    const claimed = { module: 'knowledge', strategy: 'owned', base: contentHash('Mine.\n') };
    editLock(dir, (lock) => ({ ...lock, files: { ...lock.files, [mine]: claimed } }));
    const files = duplicates(dir).map(({ file }) => file);
    expect(files.sort()).toEqual(SKILL_FILES);
  });

  it.runIf(canSymlink)('counts a skill the user made a link', async () => {
    const dir = await installed();
    renameSync(path.join(dir, WHY), path.join(dir, 'why.md'));
    symlinkSync(path.join(dir, 'why.md'), path.join(dir, WHY));
    expect(duplicates(dir).map(({ file }) => file)).toContain(WHY);
  });

  it('is silent without the plugin, and with another one installed', async () => {
    const dir = await installed();
    const other: Plugin = (id) =>
      id === `other@${BRAND.marketplaceName}` ? { scope: 'user', version: undefined } : undefined;
    expect(duplicates(dir, () => undefined)).toEqual([]);
    expect(duplicates(dir, other)).toEqual([]);
  });

  it('names only the changed copy once the plugin brings the skills', async () => {
    const dir = await installed();
    edit(dir, WHY, (text) => `${text}\nMine.\n`);
    await runInit(dir, TO_PLUGIN, { brand: BRAND });
    const found = duplicates(dir);
    expect(found.map(({ file }) => file)).toEqual([WHY]);
    expect(found[0]?.fix).toContain('delete this file');
  });
});

describe('INS-16: the plugin that brings the skills', () => {
  async function switched(): Promise<string> {
    const dir = await installed();
    await runInit(dir, TO_PLUGIN, { brand: BRAND });
    return dir;
  }

  it('is missing on this machine, with the two commands as the fix', async () => {
    const [missing, ...more] = duplicates(await switched(), () => undefined);
    expect(more).toEqual([]);
    expect(missing).toMatchObject({ severity: 'warn', file: CONFIG, local: true });
    expect(missing?.fix).toContain(pluginCommands(BRAND).join(', then '));
  });

  it('is not missed where there is no Claude Code, as in CI with --strict', async () => {
    const programs = {
      version: (name: 'node' | 'claude') => (name === 'node' ? '24.4.1' : ({ without: 'none' } as const)),
    };
    expect(duplicates(await switched(), () => undefined, { programs })).toEqual([]);
  });

  it('is named when it is older than the kit, and only then', async () => {
    const dir = await switched();
    const [older] = duplicates(dir, pluginAt('0.9.0'));
    expect(older).toMatchObject({ file: CONFIG, local: true });
    expect(older?.problem).toContain('version 0.9.0, older than this kit (1.0.0)');
    const fine = ['1.0.0', '1.1.0', undefined].flatMap((version) => duplicates(dir, pluginAt(version)));
    expect(fine).toEqual([]);
  });

  it.each(['user', 'project', 'local', 'managed'])('is updated in the scope it has: %s', async (scope) => {
    const [older] = duplicates(await switched(), () => ({ scope, version: '0.9.0' }));
    expect(older?.fix).toContain(`, then claude plugin update ${ID} --scope ${scope}, and restart`);
  });
});

describe('whether the plugin is installed', () => {
  const RECORD = 'plugins/installed_plugins.json';
  const recorded = (installs: unknown): string => JSON.stringify({ version: 2, plugins: { [ID]: installs } });

  // The machine's own settings would point the lookup at a real folder.
  beforeEach(() => {
    stubEnv('CLAUDE_CODE_PLUGIN_CACHE_DIR', '');
  });

  function installOf(record: string | undefined, project: string): ReturnType<Plugin> {
    const config = realTemp(record === undefined ? {} : { [RECORD]: record });
    stubEnv('CLAUDE_CONFIG_DIR', config);
    return claudePlugins(project, tempDir()).installed(ID);
  }

  const isInstalled = (record: string | undefined, project: string): boolean =>
    installOf(record, project) !== undefined;

  it('is read with its scope and newest version, and nothing else of the record', () => {
    const [old, recent] = ['0.9.0', '1.2.0'].map((version) => ({ scope: 'user', version }));
    expect(installOf(recorded([old, { ...recent, scope: 'managed' }]), realTemp())).toEqual({
      scope: 'managed',
      version: '1.2.0',
    });
    const odd = { scope: 'user', version: '1.0; rm x' };
    expect(installOf(recorded([odd]), realTemp())).toEqual({ scope: 'user', version: undefined });
    const project = realTemp();
    const planted = { scope: '; rm x', projectPath: project, version: '1.0.0' };
    expect(installOf(recorded([planted]), project)).toEqual({ scope: 'project', version: '1.0.0' });
  });

  it('is read from the record of Claude Code, for the user or for this project', () => {
    const project = realTemp();
    expect(isInstalled(recorded([{ scope: 'user' }]), project)).toBe(true);
    expect(isInstalled(recorded([{ scope: 'project', projectPath: project }]), project)).toBe(true);
    const elsewhere = path.join(project, 'other');
    expect(isInstalled(recorded([{ scope: 'project', projectPath: elsewhere }]), project)).toBe(false);
  });

  it.each([
    ['no record', undefined],
    ['broken JSON', '{'],
    ['another shape', '{ "plugins": [] }'],
    ['no list of installs', recorded('user')],
  ])('is a no with %s', (_name, record) => {
    expect(isInstalled(record, realTemp())).toBe(false);
  });
});

describe('the memory hooks name the skills where they are', () => {
  const LOGIN = 'docs/features/login/MEMORY.md';

  function repoWith(skills: string): string {
    const config = JSON.stringify({ version: 2, preset: 'medium', skills });
    const files = { [LOGIN]: memoryText(), 'src/auth.ts': 'export {};\n', [CONFIG]: config };
    const dir = tempRepo(files);
    setModified(dir, LOGIN, -3_600_000);
    writeFiles(dir, { 'src/auth.ts': 'export const refresh = 1;\n' });
    return dir;
  }

  it.each([
    ['local', '/handoff'],
    ['plugin', `/${BRAND.pluginName}:handoff`],
  ])('memory-stop with %s asks for %s', (skills, command) => {
    const payload = { session_id: 's1', stop_hook_active: false };
    const answer = memoryStop.answer({ payload }, { projectDir: repoWith(skills), home: tempDir() });
    expect(blockReason(answer)).toContain(`Run ${command} to record`);
  });

  it.each([
    ['local', '/new-feature'],
    ['plugin', `/${BRAND.pluginName}:new-feature`],
  ])('session-start with %s offers %s', (skills, command) => {
    const config = JSON.stringify({ version: 2, preset: 'medium', skills });
    const projectDir = tempRepo({ [CONFIG]: config, 'a.txt': '' });
    const payload = { session_id: 's1', source: 'startup' };
    const answer = sessionStart.answer({ payload }, { projectDir, home: tempDir() });
    expect(JSON.stringify(answer)).toContain(`offer ${command} <name>`);
  });
});
