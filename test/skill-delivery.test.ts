import { existsSync, mkdirSync, readFileSync, symlinkSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONFIG_VERSION } from '../src/core/config-schema.js';
import { contentHash } from '../src/core/hash.js';
import { isSkillCopy, pluginCommands, projectSkillName } from '../src/core/skill-delivery.js';
import { canSymlink, fixtureCopy, realTemp, REPO_ROOT, writeFiles } from './helpers.js';
import { existingClaudeSetup, KIT, runInit, runUninstall, runUpdate } from './init-helpers.js';
import { filesUnder } from './install-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { CONFIG, dropBases, edit, LOCK, NEXT, read } from './update-helpers.js';

const WHY = '.claude/skills/why/SKILL.md';
const SHARED_WHY = '.agents/skills/why/SKILL.md';
// Every copy the modules of the medium preset write with an agent that reads .agents/skills/.
const COPIES = [...KIT.modules.values()]
  .filter(({ manifest }) => manifest.presets.includes('medium'))
  .flatMap(({ manifest }) => manifest.files.map(({ to }) => to))
  .filter(isSkillCopy)
  .sort();
const SKILLS = COPIES.flatMap((file) => projectSkillName(file) ?? []);
const [ADD, INSTALL] = pluginCommands(TEST_BRAND);
const TO_PLUGIN = ['--yes', '--skills', 'plugin'];
const TO_LOCAL = ['--yes', '--skills', 'local'];

interface Lock {
  readonly files: Readonly<Record<string, object>>;
  readonly removed?: readonly unknown[];
}

const lockOf = (dir: string): Lock => JSON.parse(read(dir, LOCK)) as Lock;
const skillsIn = (dir: string): string[] => filesUnder(dir).filter(isSkillCopy);

/** The project's files by path, without the kit's own state. */
function filesOf(dir: string): Map<string, string> {
  const files = filesUnder(dir).filter((file) => !file.startsWith(`${TEST_BRAND.stateDir}/`));
  return new Map(files.map((file) => [file, read(dir, file)]));
}

function setSkills(dir: string, skills: string): void {
  edit(dir, CONFIG, (text) => JSON.stringify({ ...(JSON.parse(text) as object), skills }, null, 2));
}

/** A project set up with the skills in both folders, as `init --agents codex` leaves it. */
async function localProject(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  await runInit(dir, ['--yes', '--agents', 'codex']);
  expect(skillsIn(dir)).toEqual(COPIES);
  return dir;
}

describe('init --skills', () => {
  it('refuses any other place, and names the two there are', async () => {
    const { dir } = fixtureCopy('ts-app');
    const ran = await runInit(dir, ['--yes', '--skills', 'both']);
    expect(ran.code).not.toBe(0);
    expect(ran.stderr).toContain('pass local or plugin');
    expect(existsSync(path.join(dir, CONFIG))).toBe(false);
  });

  it('writes no skill with plugin, records it, and prints the two commands without running them', async () => {
    const { dir } = fixtureCopy('ts-app');
    const ran = await runInit(dir, [...TO_PLUGIN, '--agents', 'codex']);
    expect(ran.code).toBe(0);
    expect(skillsIn(dir)).toEqual([]);
    expect(JSON.parse(read(dir, CONFIG))).toMatchObject({ version: CONFIG_VERSION, skills: 'plugin' });
    expect(ran.stdout).toContain(`${ADD}, then ${INSTALL}`);
    expect(ran.stdout).toContain('no other agent can load');
  });

  it('prints the commands again when they are asked for and nothing changes', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, TO_PLUGIN);
    const again = await runInit(dir, TO_PLUGIN);
    expect(again.stdout).toContain('Nothing to change');
    expect(again.stdout).toContain(ADD);
    expect((await runInit(dir, ['--yes'])).stdout).not.toContain(ADD);
  });

  it('keeps every other file in the project, the guards, rules and settings byte for byte', async () => {
    const [local, plugin] = [fixtureCopy('ts-app').dir, fixtureCopy('ts-app').dir];
    await runInit(local, ['--yes', '--preset', 'full']);
    await runInit(plugin, [...TO_PLUGIN, '--preset', 'full']);
    const [before, after] = [filesOf(local), filesOf(plugin)];
    expect([...after.keys()]).toEqual([...before.keys()].filter((file) => !isSkillCopy(file)));
    const hooks = filesUnder(local).filter((file) => file.startsWith(`${TEST_BRAND.hookDir}/`));
    const rules = [...before.keys()].filter((file) => file.startsWith('.claude/') && !isSkillCopy(file));
    expect(hooks.length).toBeGreaterThan(0);
    for (const file of [...hooks, ...rules]) expect(read(plugin, file), file).toBe(read(local, file));
  });

  it('names every skill in the project files as the plugin does', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, [...TO_PLUGIN, '--preset', 'full']);
    const bare = new RegExp(`\`/(?:${SKILLS.join('|')})\\b`);
    expect([...filesOf(dir)].filter(([, text]) => bare.test(text)).map(([file]) => file)).toEqual([]);
    expect(read(dir, 'AGENTS.md')).toContain(`\`/${TEST_BRAND.pluginName}:new-feature <name>\``);
  });

  it('takes the owner in the commands from the repository in package.json', () => {
    const { repository } = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as {
      repository: { url: string };
    };
    const owner = /github\.com\/([^/]+)\//.exec(repository.url)?.[1];
    expect(ADD).toBe(`claude plugin marketplace add ${String(owner)}/${TEST_BRAND.npmName}`);
  });
});

describe('switching the skills to the plugin', () => {
  it.each(['init', 'update'])('takes out the unchanged copies in both folders with %s', async (command) => {
    const dir = await localProject();
    if (command === 'update') setSkills(dir, 'plugin');
    const ran = await (command === 'init' ? runInit(dir, TO_PLUGIN) : runUpdate(dir, ['--yes']));
    expect(ran.code).toBe(0);
    expect(skillsIn(dir)).toEqual([]);
    expect(existsSync(path.join(dir, '.agents'))).toBe(false);
    expect(ran.stderr).toContain(`${String(COPIES.length)} unchanged skill files go from this project`);
    expect(ran.stderr).toContain('Codex, Cursor, GitHub Copilot and Gemini CLI');
    expect(ran.stdout).toContain(ADD);
    expect(Object.keys(lockOf(dir).files).filter(isSkillCopy)).toEqual([]);
    expect(lockOf(dir).removed ?? []).toEqual([]);
    expect((await runUpdate(dir, ['--check'])).code).toBe(0);
    expect((await runInit(dir, ['--yes'])).stdout).toContain('Nothing to change');
  });

  it('writes nothing with --dry-run', async () => {
    const dir = await localProject();
    const before = filesOf(dir);
    await runInit(dir, [...TO_PLUGIN, '--dry-run']);
    expect(filesOf(dir)).toEqual(before);
  });

  it('keeps a copy the user changed, and says under which two names it is there', async () => {
    const dir = await localProject();
    edit(dir, WHY, (text) => `${text}\nMine.\n`);
    const mine = read(dir, WHY);
    const ran = await runInit(dir, TO_PLUGIN);
    expect(skillsIn(dir)).toEqual([WHY]);
    expect(read(dir, WHY)).toBe(mine);
    expect(ran.stderr).toContain(`${WHY} is not as the kit wrote it, so it stays`);
    expect(ran.stderr).toContain(`as /why and /${TEST_BRAND.pluginName}:why`);
    await runUpdate(dir, ['--yes']);
    expect(read(dir, WHY)).toBe(mine);
  });

  it('takes out a copy the user settled from its sidecar', async () => {
    const dir = await localProject();
    edit(dir, WHY, (text) => `${text}\nMine.\n`);
    dropBases(dir);
    await runUpdate(dir, ['--yes'], NEXT);
    const sidecar = `${WHY}${TEST_BRAND.sidecarSuffix}`;
    edit(dir, WHY, () => read(dir, sidecar));
    unlinkSync(path.join(dir, sidecar));
    await runInit(dir, TO_PLUGIN, NEXT);
    expect(skillsIn(dir)).toEqual([]);
  });

  it('leaves a skill of the user alone, also where the lock claims the kit wrote it', async () => {
    const dir = existingClaudeSetup();
    const own = '.claude/skills/mine/SKILL.md';
    writeFiles(dir, { [own]: 'Mine.\n' });
    const why = read(dir, WHY);
    await runInit(dir, ['--yes']);
    const claimed = { module: 'knowledge', strategy: 'owned', base: contentHash('Mine.\n') };
    edit(dir, LOCK, () => {
      const lock = lockOf(dir);
      return JSON.stringify({ ...lock, files: { ...lock.files, [own]: claimed } });
    });
    const ran = await runInit(dir, TO_PLUGIN);
    expect(read(dir, own)).toBe('Mine.\n');
    expect(read(dir, WHY)).toBe(why);
    expect(ran.stderr).not.toContain(`${WHY} is not as the kit wrote it`);
    expect(ran.stderr).not.toContain(own);
  });

  it.runIf(canSymlink)('deletes nothing through a skills folder that links out of the project', async () => {
    const dir = await localProject();
    const outside = realTemp({ 'why/SKILL.md': read(dir, SHARED_WHY) });
    const { dir: linked } = fixtureCopy('ts-app');
    mkdirSync(path.join(linked, '.agents'));
    symlinkSync(outside, path.join(linked, '.agents/skills'), 'junction');
    await runInit(linked, ['--yes']);
    const shared = { module: 'knowledge', strategy: 'owned', base: contentHash(read(dir, SHARED_WHY)) };
    edit(linked, LOCK, () => {
      const lock = lockOf(linked);
      return JSON.stringify({ ...lock, files: { ...lock.files, [SHARED_WHY]: shared } });
    });
    await runInit(linked, TO_PLUGIN);
    expect(read(outside, 'why/SKILL.md')).toBe(read(dir, SHARED_WHY));
  });
});

describe('switching the skills back to the project', () => {
  it('writes every copy again, and leaves the project as it was', async () => {
    const dir = await localProject();
    const before = filesOf(dir);
    await runInit(dir, TO_PLUGIN);
    const ran = await runInit(dir, TO_LOCAL);
    expect(ran.code).toBe(0);
    expect(ran.stdout).not.toContain(ADD);
    expect(filesOf(dir)).toEqual(before);
    expect((await runUpdate(dir, ['--check'])).code).toBe(0);
  });

  it('keeps a copy the user changed', async () => {
    const dir = await localProject();
    edit(dir, WHY, (text) => `${text}\nMine.\n`);
    const mine = read(dir, WHY);
    await runInit(dir, TO_PLUGIN);
    await runInit(dir, TO_LOCAL);
    expect(read(dir, WHY)).toBe(mine);
    expect(skillsIn(dir)).toEqual(COPIES);
  });
});

describe('update and uninstall with either place', () => {
  it('reads a config of version 1 as local, and keeps the skills', async () => {
    const dir = await localProject();
    edit(dir, CONFIG, (text) => text.replace(`"version": ${String(CONFIG_VERSION)}`, '"version": 1'));
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect(skillsIn(dir)).toEqual(COPIES);
    const config = JSON.parse(read(dir, CONFIG)) as object;
    expect(config).toMatchObject({ version: CONFIG_VERSION });
    expect(config).not.toHaveProperty('skills');
  });

  it('refuses to restore a skill the plugin brings', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, TO_PLUGIN);
    const ran = await runUpdate(dir, ['--yes', '--restore', WHY]);
    expect(ran.code).not.toBe(0);
    expect(ran.stderr).toContain('run init --skills local');
    expect(skillsIn(dir)).toEqual([]);
  });

  it('uninstalls to the same files from both', async () => {
    const [local, plugin] = [fixtureCopy('ts-app').dir, fixtureCopy('ts-app').dir];
    await runInit(local, ['--yes']);
    await runInit(plugin, TO_PLUGIN);
    for (const dir of [local, plugin]) expect((await runUninstall(dir, ['--yes'])).code).toBe(0);
    expect(skillsIn(local)).toEqual([]);
    expect([...filesOf(plugin).keys()]).toEqual([...filesOf(local).keys()]);
  });
});
