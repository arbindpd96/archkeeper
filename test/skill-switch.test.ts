import { existsSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { pluginUninstallCommand } from '../src/core/skill-delivery.js';
import { fixtureCopy } from './helpers.js';
import { type InitSetup, runInit, runUninstall } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { edit, NEXT, read } from './update-helpers.js';

const WHY = '.claude/skills/why/SKILL.md';
const WITH_PLUGIN: InitSetup = {
  plugins: () => ({
    hasSuperpowers: () => false,
    installed: () => ({ scope: 'project', version: '1.0.0' }),
    installSuperpowers: () => undefined,
  }),
};

async function project(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  await runInit(dir, ['--yes']);
  return dir;
}

it('init leaves a command it no longer writes, since only update takes files out', async () => {
  const dir = await project();
  await runInit(dir, ['--yes', '--modules', '-knowledge']);
  expect(existsSync(path.join(dir, WHY))).toBe(true);
});

it('init says that AGENTS.md stays, when only the edited block has a new version', async () => {
  const dir = await project();
  edit(dir, 'AGENTS.md', (text) => text.replace('Think before coding.', 'Think hard before coding.'));
  const before = read(dir, 'AGENTS.md');
  const { stdout } = await runInit(dir, ['--yes'], NEXT);
  expect(stdout).toContain(
    `  yours stays  AGENTS.md: the user changed it; it stays, and the file with the kit's version goes to AGENTS.md${TEST_BRAND.sidecarSuffix}\n`,
  );
  expect(read(dir, 'AGENTS.md')).toBe(before);
});

it('uninstall leaves the plugin and says how to remove it', async () => {
  const [has, lacks] = [await project(), await project()];
  const command = pluginUninstallCommand('project', TEST_BRAND);
  expect((await runUninstall(has, ['--yes'], WITH_PLUGIN)).stdout).toContain(command);
  expect((await runUninstall(lacks, ['--yes'])).stdout).not.toContain('plugin');
});
