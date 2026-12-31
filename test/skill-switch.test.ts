import { existsSync, mkdirSync, symlinkSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseConfig } from '../src/core/config.js';
import { isSkillCopy, pluginCommands, pluginUninstallCommand } from '../src/core/skill-delivery.js';
import { canSymlink, fixtureCopy, writeFiles } from './helpers.js';
import { existingClaudeSetup, type InitSetup, runInit, runUninstall, runUpdate } from './init-helpers.js';
import { filesUnder } from './install-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { CONFIG, dropBases, edit, LOCK, NEXT, read, SETTINGS } from './update-helpers.js';

const WHY = '.claude/skills/why/SKILL.md';
const SIDECAR = `${WHY}${TEST_BRAND.sidecarSuffix}`;
const TO_PLUGIN = ['--yes', '--skills', 'plugin'];
const TO_LOCAL = ['--yes', '--skills', 'local'];
const [ADD] = pluginCommands(TEST_BRAND);
const WITH_PLUGIN: InitSetup = {
  plugins: () => ({
    hasSuperpowers: () => false,
    installed: () => ({ scope: 'project', version: '1.0.0' }),
    installSuperpowers: () => undefined,
  }),
};

const skillsIn = (dir: string): string[] => filesUnder(dir).filter(isSkillCopy);
const baseOf = (dir: string, file: string): unknown =>
  (JSON.parse(read(dir, LOCK)) as { files: Record<string, { base: unknown }> }).files[file]?.base;

async function project(...args: string[]): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  await runInit(dir, ['--yes', ...args]);
  return dir;
}

/** A project whose changed why skill has the next kit's version waiting beside it. */
async function withSidecar(): Promise<{ dir: string; written: string }> {
  const dir = await project();
  const written = read(dir, WHY);
  edit(dir, WHY, (text) => `${text}\nMine.\n`);
  dropBases(dir);
  await runUpdate(dir, ['--yes'], NEXT);
  expect(existsSync(path.join(dir, SIDECAR))).toBe(true);
  return { dir, written };
}

describe('the format of the config', () => {
  it('goes to 2 with the plugin, and back to 1 without the key, byte for byte', async () => {
    const dir = await project();
    edit(dir, CONFIG, (text) =>
      text.replace('"preset"', '"team": { "id": 1E+400,   "x": 1.10 },\n  "preset"'),
    );
    const before = read(dir, CONFIG);
    expect(before).toContain('"version": 1,');
    const there = await runInit(dir, TO_PLUGIN);
    expect(there.stdout).toContain(`${CONFIG} moves from format 1 to 2`);
    expect(JSON.parse(read(dir, CONFIG))).toMatchObject({ version: 2, skills: 'plugin' });
    await runInit(dir, TO_LOCAL);
    expect(read(dir, CONFIG)).toBe(before);
  });

  it('stays as it is in a project that never chose the plugin', async () => {
    const dir = await project();
    const before = read(dir, CONFIG);
    expect((await runUpdate(dir, ['--check'])).code).toBe(0);
    await runInit(dir, TO_LOCAL);
    expect(read(dir, CONFIG)).toBe(before);
  });

  it.each([
    ['{"version":1,"preset":"small","skills":"plugin"}', '{"version":2,"preset":"small","skills":"plugin"}'],
    ['{"version":2,"preset":"small"}', '{"version":1,"preset":"small"}'],
    ['{"version":2,"skills":"local","preset":"small"}', '{"version":1,"preset":"small"}'],
    ['{"preset":"small"}', '{"preset":"small"}'],
  ])('is set right where someone edited it by hand: %s', (text, wanted) => {
    expect(parseConfig(text).current).toBe(wanted);
  });

  it('never drops a value of skills that is none, or one of two', () => {
    expect(() => parseConfig('{"version":1,"preset":"small","skills":"both"}')).toThrow(
      'set skills to local',
    );
    const twice = '{"version":2,"preset":"small","skills":"plugin","skills":"local"}';
    expect(() => parseConfig(twice)).toThrow('the key "skills" twice');
  });
});

describe('a switch to the plugin takes out only what the kit wrote', () => {
  it('leaves any other file of the kit, such as a hook it no longer writes', async () => {
    const dir = await project('--preset', 'full', '--stop-check');
    edit(dir, SETTINGS, () => '{}\n');
    await runInit(dir, [...TO_PLUGIN, '--modules', '-stop-check']);
    expect(existsSync(path.join(dir, TEST_BRAND.hookDir, 'stop-check.mjs'))).toBe(true);
    expect(skillsIn(dir)).toEqual([]);
  });

  it('is what init with local never does, also to a skill it no longer writes', async () => {
    const dir = await project();
    await runInit(dir, [...TO_LOCAL, '--modules', '-knowledge']);
    expect(existsSync(path.join(dir, WHY))).toBe(true);
  });

  it("keeps a skill of the user's own as theirs once its sidecar is gone", async () => {
    const dir = existingClaudeSetup();
    writeFiles(dir, { [WHY]: 'My why.\n' });
    await runInit(dir, ['--yes']);
    expect(baseOf(dir, WHY)).toBeNull();
    unlinkSync(path.join(dir, SIDECAR));
    const ran = await runInit(dir, TO_PLUGIN);
    expect(ran.stderr).not.toContain(`${WHY} is not as the kit wrote it`);
    expect(baseOf(dir, WHY)).toBeNull();
    await runUninstall(dir, ['--yes', '--force']);
    expect(read(dir, WHY)).toBe('My why.\n');
  });
});

describe('what stays beside a skill that goes', () => {
  it('is no sidecar that is still as the kit wrote it', async () => {
    const { dir, written } = await withSidecar();
    edit(dir, WHY, () => written);
    await runInit(dir, TO_PLUGIN, NEXT);
    expect(existsSync(path.join(dir, path.dirname(WHY)))).toBe(false);
  });

  it('is named: a sidecar the user edited, and a file of their own', async () => {
    const { dir, written } = await withSidecar();
    edit(dir, WHY, () => written);
    edit(dir, SIDECAR, (text) => `${text}\nMine.\n`);
    const notes = '.claude/skills/why/notes.md';
    writeFiles(dir, { [notes]: 'Notes.\n' });
    const ran = await runInit(dir, TO_PLUGIN, NEXT);
    expect(existsSync(path.join(dir, WHY))).toBe(false);
    expect(read(dir, SIDECAR)).toContain('Mine.');
    expect(read(dir, notes)).toBe('Notes.\n');
    for (const file of [notes, SIDECAR]) expect(ran.stderr).toContain(file);
    expect(ran.stderr).toContain('stay, though the skill beside them goes');
  });

  it('is named when the lock is lost, and nothing goes', async () => {
    const dir = await project();
    const before = skillsIn(dir);
    unlinkSync(path.join(dir, LOCK));
    const ran = await runInit(dir, TO_PLUGIN);
    expect(skillsIn(dir)).toEqual(before);
    expect(ran.stderr).toContain('the lock does not say that the kit wrote');
    for (const file of before) expect(ran.stderr).toContain(file);
  });

  it('counts no skill the user deleted before', async () => {
    const dir = await project();
    const { length } = skillsIn(dir);
    unlinkSync(path.join(dir, WHY));
    const ran = await runInit(dir, TO_PLUGIN);
    expect(ran.stderr).toContain(`so ${String(length - 1)} unchanged skill files go`);
  });
});

describe.runIf(canSymlink)('with one skill folder linked to the other', () => {
  it.each([
    ['.agents/skills', '.claude/skills'],
    ['.claude/skills', '.agents/skills'],
  ])('%s to %s, both ways work, and each file counts once', async (link, folder) => {
    const { dir } = fixtureCopy('ts-app');
    mkdirSync(path.join(dir, folder), { recursive: true });
    mkdirSync(path.join(dir, path.posix.dirname(link)), { recursive: true });
    symlinkSync(path.join(dir, folder), path.join(dir, link), 'junction');
    await runInit(dir, ['--yes', '--agents', 'codex']);
    const before = skillsIn(dir);
    expect(before.length).toBeGreaterThan(0);
    const there = await runInit(dir, TO_PLUGIN);
    expect(there.code).toBe(0);
    expect(there.stderr).toContain(`so ${String(before.length)} unchanged skill files go`);
    expect(skillsIn(dir)).toEqual([]);
    expect(existsSync(path.join(dir, link))).toBe(true);
    expect((await runInit(dir, TO_LOCAL)).code).toBe(0);
    expect(skillsIn(dir)).toEqual(before);
  });
});

describe("init's row for AGENTS.md with an edited block", () => {
  const MINE = 'Every feature of ours keeps its working memory';
  const AGENTS_SIDECAR = `AGENTS.md${TEST_BRAND.sidecarSuffix}`;

  it('says that the other blocks are updated, when the plugin changes those too', async () => {
    const dir = await project();
    edit(dir, 'AGENTS.md', (text) => text.replace('Each feature keeps its working memory', MINE));
    const before = read(dir, 'AGENTS.md');
    const { code, stdout } = await runInit(dir, TO_PLUGIN);
    expect(code).toBe(2);
    expect(stdout).toContain(
      `  yours stays  AGENTS.md: the user changed it; that block stays, the kit's other blocks in the file are updated, and the file with the kit's version goes to ${AGENTS_SIDECAR}\n`,
    );
    expect(read(dir, 'AGENTS.md')).toContain(MINE);
    expect(read(dir, 'AGENTS.md')).not.toBe(before);
  });

  it('says that the file stays, when only the edited block has a new version', async () => {
    const dir = await project();
    edit(dir, 'AGENTS.md', (text) => text.replace('Think before coding.', 'Think hard before coding.'));
    const before = read(dir, 'AGENTS.md');
    const { stdout } = await runInit(dir, ['--yes'], NEXT);
    expect(stdout).toContain(
      `  yours stays  AGENTS.md: the user changed it; it stays, and the file with the kit's version goes to ${AGENTS_SIDECAR}\n`,
    );
    expect(read(dir, 'AGENTS.md')).toBe(before);
  });
});

describe('the steps for the plugin', () => {
  it('come before the one restart', async () => {
    const { dir } = fixtureCopy('ts-app');
    const { stdout } = await runInit(dir, TO_PLUGIN);
    expect(stdout.match(/Restart Claude Code/gu)).toHaveLength(1);
    expect(stdout.indexOf(ADD)).toBeLessThan(stdout.indexOf('Restart Claude Code'));
    expect(stdout).toContain(`run /${TEST_BRAND.pluginName}:new-feature <name>`);
  });

  it('are printed for a colleague who lacks the plugin, though nothing changes', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, TO_PLUGIN);
    const without = await runInit(dir, ['--yes']);
    expect(without.stdout).toContain('Nothing to change');
    expect(without.stdout).toContain('Claude Code does not have it on this machine yet:');
    expect(without.stdout).toContain(ADD);
    expect((await runInit(dir, ['--yes'], WITH_PLUGIN)).stdout).not.toContain(ADD);
  });

  it('end with uninstall, which leaves the plugin and says how to remove it', async () => {
    const [has, lacks] = [await project(), await project()];
    const command = pluginUninstallCommand('project', TEST_BRAND);
    expect((await runUninstall(has, ['--yes'], WITH_PLUGIN)).stdout).toContain(command);
    expect((await runUninstall(lacks, ['--yes'])).stdout).not.toContain('plugin');
  });
});
