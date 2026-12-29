import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { claudePlugins } from '../src/cli/compose-install.js';
import { BRAND } from '../src/core/brand.js';
import { skillsPluginId } from '../src/core/skill-delivery.js';
import { memoryStop } from '../src/hooks/runtime/memory/memory-stop.js';
import { sessionStart } from '../src/hooks/runtime/memory/session-start.js';
import { CONFIG, installAt, installed, WHY } from './doctor-install-helpers.js';
import { realTemp, stubEnv, tempDir, tempRepo, writeFiles } from './helpers.js';
import { blockReason, memoryText, setModified } from './hook-helpers.js';
import { runInit } from './init-helpers.js';
import { edit } from './update-helpers.js';

const ID = skillsPluginId(BRAND);
const SKILL_FILES = ['adr', 'doctor-fix', 'handoff', 'new-feature', 'resolve', 'update-map', 'why'].map(
  (skill) => `.claude/skills/${skill}/SKILL.md`,
);
const hasPlugin = (id: string): boolean => id === ID;

function duplicates(dir: string, installedIds = hasPlugin): ReturnType<typeof installAt>['findings'] {
  return installAt(dir, { hasPlugin: installedIds }).findings.filter(({ id }) => id === 'INS-16');
}

describe('INS-16: a skill that Claude Code has twice (ADR-0016)', () => {
  it('names each skill of the project as both, with the fix, once the plugin is installed', async () => {
    const dir = await installed();
    const found = duplicates(dir);
    expect(found.map(({ file }) => file).sort()).toEqual(SKILL_FILES);
    const why = found.find(({ file }) => file === WHY);
    expect(why).toMatchObject({ severity: 'warn', local: true });
    expect(why?.problem).toContain(`as /why and as /${BRAND.pluginName}:why`);
    expect(why?.fix).toContain('init --skills plugin');
  });

  it('is silent without the plugin, and with another one installed', async () => {
    const dir = await installed();
    expect(duplicates(dir, () => false)).toEqual([]);
    expect(duplicates(dir, (id) => id === `other@${BRAND.marketplaceName}`)).toEqual([]);
  });

  it('names only the changed copy once the plugin brings the skills', async () => {
    const dir = await installed();
    edit(dir, WHY, (text) => `${text}\nMine.\n`);
    await runInit(dir, ['--yes', '--skills', 'plugin'], { brand: BRAND });
    const found = duplicates(dir);
    expect(found.map(({ file }) => file)).toEqual([WHY]);
    expect(found[0]?.fix).toContain('delete this file');
  });
});

describe('whether the plugin is installed', () => {
  const RECORD = 'plugins/installed_plugins.json';
  const recorded = (installs: unknown): string => JSON.stringify({ version: 2, plugins: { [ID]: installs } });

  // The machine's own settings would point the lookup at a real folder.
  beforeEach(() => {
    stubEnv('CLAUDE_CODE_PLUGIN_CACHE_DIR', '');
  });

  function isInstalled(record: string | undefined, project: string): boolean {
    const config = realTemp(record === undefined ? {} : { [RECORD]: record });
    stubEnv('CLAUDE_CONFIG_DIR', config);
    return claudePlugins(project, tempDir()).hasPlugin(ID);
  }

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
