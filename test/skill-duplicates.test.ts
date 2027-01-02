import { renameSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { claudePlugins } from '../src/cli/compose-install.js';
import { BRAND } from '../src/core/brand.js';
import type { DoctorFinding } from '../src/core/doctor/finding.js';
import { contentHash } from '../src/core/hash.js';
import { pluginRepository, skillsPluginId } from '../src/core/skill-delivery.js';
import { editLock, installAt, installed, type InstallSetup, WHY } from './doctor-install-helpers.js';
import { canSymlink, realTemp, stubEnv, tempDir, writeFiles } from './helpers.js';

const ID = skillsPluginId(BRAND);
const SKILL_FILES = ['decide', 'fix', 'map', 'resolve', 'save', 'start', 'why'].map(
  (skill) => `.claude/skills/${skill}/SKILL.md`,
);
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
      /^run claude plugin uninstall \S+ --scope user, or npx .+ setup --skills plugin, which changes the project for everyone/u,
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
