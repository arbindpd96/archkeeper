import { describe, expect, it } from 'vitest';
import { fixtureCopy } from './helpers.js';
import { type InitSetup, KIT, runInit, runUninstall } from './init-helpers.js';
import { CONFIG, edit, read, SETTINGS } from './update-helpers.js';

const PLUGIN = 'superpowers@claude-plugins-official';
const STAYS =
  `Superpowers stays on in ${SETTINGS}. ` +
  `To turn it off for everyone in this project, run ` +
  `"claude plugin disable ${PLUGIN} --scope project", then commit that file.\n`;

function turnOn(dir: string, value = 'true'): void {
  const start = `{\n  // Ours.\n  "enabledPlugins": { "${PLUGIN}": ${value} },`;
  edit(dir, SETTINGS, (text) => start + text.slice(text.indexOf('{') + 1));
}

/** A project where init installed Superpowers, which a stand-in turns on in the settings as Claude Code would. */
async function withSuperpowers(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  const plugins: InitSetup['plugins'] = () => ({
    hasSuperpowers: () => false,
    installed: () => undefined,
    installSuperpowers: () => {
      turnOn(dir);
      return undefined;
    },
  });
  expect((await runInit(dir, ['--yes', '--install-superpowers'], { plugins })).code).toBe(0);
  return dir;
}

describe('uninstall where init installed Superpowers', () => {
  it('says in its plan that the plugin stays on and how to turn it off, and leaves it on', async () => {
    const dir = await withSuperpowers();
    for (const flag of ['--dry-run', '--yes']) {
      const { code, stdout } = await runUninstall(dir, [flag]);
      expect(code).toBe(0);
      expect(stdout.split(STAYS)).toHaveLength(2);
      expect(stdout.indexOf(STAYS)).toBeLessThan(stdout.search(/Dry run:|Done\./));
    }
    expect(read(dir, SETTINGS)).toContain(`"${PLUGIN}": true`);
  });

  it('names the plugin that init installs', () => {
    expect(KIT.compose.superpowers.commands).toEqual([`claude plugin install ${PLUGIN} --scope project`]);
  });

  it.each([
    ['nobody chose it in init', ['--yes'], 'true'],
    ['the project turned it off', ['--yes', '--with', 'superpowers'], 'false'],
  ])('says nothing where %s', async (_name, args, value) => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, args);
    turnOn(dir, value);
    expect((await runUninstall(dir, ['--dry-run'])).stdout).not.toContain('Superpowers');
  });

  it('says nothing where it was chosen but never installed', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, ['--yes', '--with', 'superpowers']);
    expect((await runUninstall(dir, ['--dry-run'])).stdout).not.toContain('Superpowers');
  });

  it.each(['', '{ "compose": ', '[]', '['.repeat(3000)])(
    'still uninstalls with a config that reads %.20j',
    async (text) => {
      const dir = await withSuperpowers();
      edit(dir, CONFIG, () => text);
      const { code, stdout } = await runUninstall(dir, ['--yes']);
      expect(code).toBe(0);
      expect(stdout).not.toContain('Superpowers');
    },
  );
});
