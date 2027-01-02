import { realpathSync, renameSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { claudePlugins } from '../src/cli/compose-install.js';
import { BRAND } from '../src/core/brand.js';
import type { DoctorFinding } from '../src/core/doctor/finding.js';
import { contentHash } from '../src/core/hash.js';
import { skillsPluginId } from '../src/core/skill-delivery.js';
import { LOCAL_SETTINGS_FILE } from '../src/core/targets.js';
import {
  CONFIG,
  editLock,
  installAt,
  installed,
  type InstallSetup,
  SETTINGS,
  WHY,
} from './doctor-install-helpers.js';
import { canSymlink, realTemp, stubEnv, tempDir, writeFiles } from './helpers.js';
import { edit } from './update-helpers.js';

const ID = skillsPluginId(BRAND);
type Plugin = NonNullable<InstallSetup['plugin']>;
const pluginAt =
  (version?: string, scope = 'user', only = ID): Plugin =>
  (id, counts = () => true) =>
    id === only && counts(scope) ? { scope, version } : undefined;

function oldPlugin(dir: string, plugin: Plugin): DoctorFinding[] {
  return installAt(dir, { plugin }).findings.filter(({ id }) => id === 'INS-16');
}

function enablePlugin(dir: string): void {
  edit(dir, SETTINGS, (text) =>
    JSON.stringify({ ...(JSON.parse(text) as object), enabledPlugins: { [ID]: true } }),
  );
}

const enableForOne = (dir: string): void => {
  writeFiles(dir, { [LOCAL_SETTINGS_FILE]: JSON.stringify({ enabledPlugins: { [ID]: true } }) });
};

const RECORD = 'plugins/installed_plugins.json';
const recorded = (installs: unknown): string => JSON.stringify({ version: 2, plugins: { [ID]: installs } });

/** Claude Code's record of the plugin for a project: one install for each scope and version. */
function installedAs(
  dir: string,
  ...installs: readonly (readonly [scope: string, version: string])[]
): Plugin {
  const installsHere = installs.map(([scope, version]) => ({ scope, version, projectPath: dir }));
  stubEnv('CLAUDE_CODE_PLUGIN_CACHE_DIR', '');
  stubEnv('CLAUDE_CONFIG_DIR', realTemp({ [RECORD]: recorded(installsHere) }));
  return claudePlugins(realpathSync.native(dir), tempDir()).installed;
}

describe('INS-16: a plugin that still brings the commands', () => {
  it('says once that each command is there twice, and how to update the plugin in its scope', async () => {
    const dir = await installed();
    enablePlugin(dir);
    const found = oldPlugin(dir, pluginAt('0.3.2', 'project'));
    expect(found).toHaveLength(1);
    const [only] = found;
    expect(only).toMatchObject({ severity: 'warn', file: CONFIG, local: true });
    expect(only?.problem).toContain('your plugin has version 0.3.2');
    expect(only?.problem).toContain(`with ${BRAND.pluginName}: in front of its name`);
    expect(only?.fix).toBe(
      `run claude plugin marketplace update ${BRAND.marketplaceName}, then ` +
        `claude plugin update ${ID} --scope project, and restart Claude Code.`,
    );
  });

  it('is silent for a plugin of the project that its settings no longer name, since it is off', async () => {
    expect(oldPlugin(await installed(), pluginAt('0.3.2', 'project'))).toEqual([]);
  });

  it('names the scope that is on, after the plugin left the team’s settings and came back for one person', async () => {
    const dir = await installed();
    enableForOne(dir);
    const [only] = oldPlugin(dir, installedAs(dir, ['project', '0.3.2'], ['local', '0.3.2']));
    expect(only?.fix).toContain(`claude plugin update ${ID} --scope local`);
  });

  it('still finds the old install that is on beside a newer one that is off', async () => {
    const dir = await installed();
    enableForOne(dir);
    const [only] = oldPlugin(dir, installedAs(dir, ['project', '0.4.0'], ['local', '0.3.2']));
    expect(only?.fix).toContain(`claude plugin update ${ID} --scope local`);
  });

  it('is silent where only an install that is off is old', async () => {
    const dir = await installed();
    enableForOne(dir);
    expect(oldPlugin(dir, installedAs(dir, ['project', '0.3.2'], ['local', '0.4.0']))).toEqual([]);
  });

  it('counts an install for the team that one person switched on for themselves', async () => {
    const dir = await installed();
    enableForOne(dir);
    const [only] = oldPlugin(dir, installedAs(dir, ['project', '0.3.2']));
    expect(only?.fix).toContain(`claude plugin update ${ID} --scope project`);
  });

  it('asks to update the other projects first where the plugin serves them too', async () => {
    const [only] = oldPlugin(await installed(), pluginAt('0.3.2', 'user'));
    expect(only?.problem).toContain(`still brings ${BRAND.displayName}'s commands`);
    expect(only?.fix).toMatch(/^first run npx \S+ update in your other projects with \S+, then run claude /u);
  });

  it.each([
    ['the first version without the commands', pluginAt('0.4.0')],
    ['a later version', pluginAt('1.0.0')],
    ['a version the record does not say', pluginAt()],
    ['no plugin', () => undefined],
    ['only another plugin', pluginAt('0.3.2', 'user', `other@${BRAND.marketplaceName}`)],
  ] satisfies [string, Plugin][])('is silent with %s', async (_name, plugin) => {
    expect(oldPlugin(await installed(), plugin)).toEqual([]);
  });

  it('is silent where another marketplace has the name of the kit, since the update would be its', async () => {
    const dir = await installed();
    const source = { source: 'github', repo: 'someone/else' };
    const settings = { extraKnownMarketplaces: { [BRAND.marketplaceName]: { source } } };
    edit(dir, SETTINGS, (text) => JSON.stringify({ ...(JSON.parse(text) as object), ...settings }));
    expect(oldPlugin(dir, pluginAt('0.3.2'))).toEqual([]);
  });

  it('never looks for the plugin where the project has no command of the kit', async () => {
    const dir = await installed();
    const mine = '.claude/skills/mine/SKILL.md';
    writeFiles(dir, { [mine]: 'Mine.\n' });
    const claimed = { module: 'knowledge', strategy: 'owned', base: contentHash('Mine.\n') };
    editLock(dir, (lock) => ({ ...lock, files: { [mine]: claimed } }));
    const asked: string[] = [];
    oldPlugin(dir, (id) => {
      asked.push(id);
      return undefined;
    });
    expect(asked).not.toContain(ID);
  });

  it.runIf(canSymlink)('counts a command the user made a link', async () => {
    const dir = await installed();
    renameSync(path.join(dir, WHY), path.join(dir, 'why.md'));
    symlinkSync(path.join(dir, 'why.md'), path.join(dir, WHY));
    editLock(dir, ({ files, ...lock }) => ({ ...lock, files: { [WHY]: files[WHY] } }));
    expect(oldPlugin(dir, pluginAt('0.3.2'))).toHaveLength(1);
  });
});

describe('whether the plugin is installed', () => {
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
