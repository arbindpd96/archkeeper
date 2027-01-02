import { existsSync, mkdirSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseConfig } from '../src/core/config.js';
import { pluginCommands, pluginRepository, skillsPluginId } from '../src/core/skill-delivery.js';
import { canSymlink, fixtureCopy, writeFiles } from './helpers.js';
import { type InitRan, runInit, runUninstall, runUpdate } from './init-helpers.js';
import { filesUnder } from './install-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { oldProject } from './plugin-commands-helpers.js';
import { CONFIG, edit, LOCK, NEXT, read, SETTINGS } from './update-helpers.js';

const SMALL = ['--yes', '--preset', 'small', '--agents', 'codex'];
const SAVE = '.claude/skills/save/SKILL.md';
const RESOLVE = '.claude/skills/resolve/SKILL.md';
const LONG_NAME = `/${TEST_BRAND.pluginName}:`;
const PLUGIN = skillsPluginId(TEST_BRAND);
const NAME = TEST_BRAND.marketplaceName;
const MARKETPLACE = `extraKnownMarketplaces ${NAME}`;
const OWN = { source: { source: 'github', repo: pluginRepository(TEST_BRAND) } };
const FOREIGN = { source: { source: 'github', repo: 'example-test/other' } };
const SAYS_MOVED = `the commands now live in this project, without "${TEST_BRAND.pluginName}:"`;
const SAYS_OFF = `Claude Code switches ${PLUGIN} off`;

async function newProject(): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  await runInit(dir, SMALL);
  return dir;
}

const isSkill = (file: string): boolean => /^\.(?:claude|agents)\/skills\//.test(file);
const textsIn = (dir: string, wanted: (file: string) => boolean): string[][] =>
  filesUnder(dir)
    .filter(wanted)
    .map((file) => [file, read(dir, file)]);
const isLocal = (file: string): boolean => file.startsWith(`${TEST_BRAND.stateDir}/local/`);
const allOf = (dir: string): string[][] => textsIn(dir, (file) => !isLocal(file));
const said = ({ stdout, stderr }: InitRan): string => `${stdout}${stderr}`;
const settingsOf = (dir: string): unknown => JSON.parse(read(dir, SETTINGS));

function change(dir: string, values: object): void {
  edit(dir, SETTINGS, (text) => JSON.stringify({ ...(JSON.parse(text) as object), ...values }, null, 2));
}

it.each([['--skills', 'local'], ['--skills', 'plugin'], ['--offer-plugin'], ['--no-offer-plugin']])(
  'init no longer knows %s %s',
  async (...flags) => {
    const { dir } = fixtureCopy('ts-app');
    const before = filesUnder(dir);
    const ran = await runInit(dir, ['--yes', ...flags]);
    expect(ran.code).toBe(1);
    expect(ran.stderr).toContain(`unknown option '${flags[0]}'`);
    expect(filesUnder(dir)).toEqual(before);
  },
);

describe('a project that 0.3.2 set up with the commands from the plugin', () => {
  const both = (['offered', 'notOffered'] as const).flatMap((way) =>
    (['update', 'init'] as const).map((command) => [way, command] as const),
  );

  it.each(both)('%s, gets every command as a file with %s', async (way, command) => {
    const dir = oldProject(way);
    expect(filesUnder(dir).filter(isSkill)).toEqual([]);
    const ran = await (command === 'update' ? runUpdate(dir, ['--yes']) : runInit(dir, ['--yes']));
    expect(ran.code).toBe(0);
    const fresh = await newProject();
    expect(textsIn(dir, isSkill)).toEqual(textsIn(fresh, isSkill));
    for (const file of ['AGENTS.md', 'CLAUDE.md']) expect(read(dir, file)).toBe(read(fresh, file));
    // A hook event that 0.3.2 did not know comes last, so the order differs.
    expect(settingsOf(dir)).toEqual(settingsOf(fresh));
    expect(read(dir, 'AGENTS.md')).not.toContain(LONG_NAME);
    expect(said(ran)).toContain(SAYS_MOVED);
    expect((await runUpdate(dir, ['--check'])).code).toBe(0);
  });

  it.each(['offered', 'notOffered'] as const)('%s, loses only the old keys of its config', async (way) => {
    const dir = oldProject(way);
    const team = '"team": { "id": 1E+400,   "x": 1.10 },';
    edit(dir, CONFIG, (text) => text.replace('"preset"', `${team}\n  "preset"`));
    await runUpdate(dir, ['--yes']);
    expect(read(dir, CONFIG)).toContain(team);
    const config = JSON.parse(read(dir, CONFIG)) as Record<string, unknown>;
    expect(config).toMatchObject({ version: 1, preset: 'small' });
    expect(Object.keys(config)).not.toContain('skills');
    expect(Object.keys(config)).not.toContain('offerPlugin');
  });

  it('hears once where the commands are, and that the short name is the one to type', async () => {
    const dir = oldProject('notOffered');
    const first = said(await runUpdate(dir, ['--yes']));
    const example = /in front of their names, such as \/([a-z-]+)/u.exec(first)?.[1] ?? 'none';
    expect(first).toContain(SAYS_MOVED);
    expect(existsSync(path.join(dir, '.claude/skills', example, 'SKILL.md'))).toBe(true);
    expect(first).not.toContain(SAYS_OFF);
    const second = said(await runUpdate(dir, ['--yes']));
    expect(second).toContain('Nothing to change');
    expect(second).not.toContain(SAYS_MOVED);
  });

  it.each([['--check'], ['--dry-run']])('hears it before anything is written, with %s', async (flag) => {
    const dir = oldProject('offered');
    const before = allOf(dir);
    const ran = await runUpdate(dir, [flag]);
    expect(ran.code).toBe(flag === '--check' ? 1 : 0);
    expect(said(ran)).toContain(SAYS_MOVED);
    expect(said(ran)).toContain(SAYS_OFF);
    expect(allOf(dir)).toEqual(before);
  });

  it('is uninstalled without an update first', async () => {
    const dir = oldProject('offered');
    expect((await runUninstall(dir, ['--yes'])).code).toBe(0);
    expect(existsSync(path.join(dir, CONFIG))).toBe(false);
    expect(existsSync(path.join(dir, SETTINGS))).toBe(false);
  });

  it('keeps a block of AGENTS.md that somebody changed, and gets the others anew', async () => {
    const dir = oldProject('notOffered');
    const mine = 'Every feature of ours keeps its working memory';
    edit(dir, 'AGENTS.md', (text) => text.replace('Each feature keeps its working memory', mine));
    const { code, stdout } = await runInit(dir, ['--yes'], NEXT);
    expect(code).toBe(2);
    expect(stdout).toContain(
      "  yours stays  AGENTS.md: the user changed it; that block stays, the kit's other blocks in the file are updated",
    );
    expect(read(dir, 'AGENTS.md')).toContain(mine);
    expect(read(dir, 'AGENTS.md')).toContain('## Principles for every change');
  });

  it.runIf(canSymlink).each([
    ['.agents/skills', '.claude/skills'],
    ['.claude/skills', '.agents/skills'],
  ])('gets them through %s as a link to %s', async (link, folder) => {
    const dir = oldProject('notOffered');
    mkdirSync(path.join(dir, folder), { recursive: true });
    mkdirSync(path.join(dir, path.posix.dirname(link)), { recursive: true });
    symlinkSync(path.join(dir, folder), path.join(dir, link), 'junction');
    expect((await runUpdate(dir, ['--yes'])).code).toBe(0);
    expect(read(dir, SAVE)).toContain('name: save');
    expect((await runUpdate(dir, ['--check'])).code).toBe(0);
  });
});

describe('the offer to the team that 0.3.2 wrote', () => {
  it('goes, and everybody hears that the agents go off and how to get them back', async () => {
    const dir = oldProject('offered');
    expect(read(dir, SETTINGS)).toContain(PLUGIN);
    const text = said(await runUpdate(dir, ['--yes']));
    expect(read(dir, SETTINGS)).not.toContain(PLUGIN);
    expect(read(dir, SETTINGS)).not.toContain('extraKnownMarketplaces');
    expect(text).toContain(SAYS_OFF);
    for (const command of pluginCommands(TEST_BRAND)) expect(text).toContain(command);
  });

  it('stays where somebody changed it, with a word, and the plugin of someone else stays too', async () => {
    const dir = oldProject('offered');
    const mine = { [NAME]: { ...OWN, autoUpdate: true } };
    change(dir, {
      extraKnownMarketplaces: mine,
      enabledPlugins: { [PLUGIN]: true, 'theirs@example-test': true },
    });
    const text = said(await runUpdate(dir, ['--yes']));
    expect(settingsOf(dir)).toMatchObject({
      extraKnownMarketplaces: mine,
      enabledPlugins: { 'theirs@example-test': true },
    });
    expect(read(dir, SETTINGS)).not.toContain(PLUGIN);
    expect(text).toContain(MARKETPLACE);
  });

  it('is named by the first setup that leaves it, and by no later one', async () => {
    const dir = oldProject('offered');
    change(dir, { extraKnownMarketplaces: { [NAME]: { ...OWN, autoUpdate: true } } });
    const kept = `${MARKETPLACE}: the kit no longer writes it, but the user changed it; kept`;
    expect((await runInit(dir, ['--yes'])).stderr).toContain(kept);
    expect((await runInit(dir, ['--yes'])).stderr).not.toContain(kept);
  });

  it('stays off where somebody switched it off, and nobody hears that it goes', async () => {
    const dir = oldProject('offered');
    change(dir, { enabledPlugins: { [PLUGIN]: false } });
    const text = said(await runUpdate(dir, ['--yes']));
    expect(settingsOf(dir)).toMatchObject({ enabledPlugins: { [PLUGIN]: false } });
    expect(text).not.toContain(SAYS_OFF);
  });

  it('leaves a marketplace that the lock does not call the kit’s, though it is the same', async () => {
    const dir = oldProject('offered');
    edit(dir, LOCK, (text) => {
      const lock = JSON.parse(text) as { json: Record<string, Record<string, string>> };
      const owned = Object.entries(lock.json[SETTINGS] ?? {}).filter(([key]) => key !== MARKETPLACE);
      const json = { ...lock.json, [SETTINGS]: Object.fromEntries(owned) };
      return `${JSON.stringify({ ...lock, json }, null, 2)}\n`;
    });
    await runUpdate(dir, ['--yes']);
    expect(settingsOf(dir)).toMatchObject({ extraKnownMarketplaces: { [NAME]: OWN } });
    expect(read(dir, SETTINGS)).not.toContain(PLUGIN);
  });

  it('leaves the lines and comments of a marketplace beside it', async () => {
    const dir = oldProject('offered');
    const team = '// ours\n    "team": { "source": { "source": "github", "repo": "a/b" } },';
    edit(dir, SETTINGS, (text) =>
      text.replace('"extraKnownMarketplaces": {', `"extraKnownMarketplaces": {\n    ${team}`),
    );
    await runUpdate(dir, ['--yes']);
    expect(read(dir, SETTINGS)).toContain(team.slice(0, -1));
    expect(read(dir, SETTINGS)).not.toContain(`"${NAME}"`);
  });

  it('names no command that would install from another source under the kit’s name', async () => {
    const dir = oldProject('offered');
    change(dir, { extraKnownMarketplaces: { [NAME]: FOREIGN } });
    const text = said(await runUpdate(dir, ['--yes']));
    expect(settingsOf(dir)).toMatchObject({ extraKnownMarketplaces: { [NAME]: FOREIGN } });
    expect(read(dir, SETTINGS)).not.toContain(PLUGIN);
    expect(text).toContain(SAYS_OFF);
    expect(text).toContain(`names another source for the marketplace ${NAME}`);
    expect(text).not.toContain('claude plugin install');
  });
});

describe('a command file that is not the kit’s', () => {
  it('stays as its owner wrote it, with the kit’s version beside it', async () => {
    const dir = oldProject('offered');
    const mine = '---\nname: resolve\ndescription: Mine.\n---\n\nMine.\n';
    writeFiles(dir, { [RESOLVE]: mine });
    expect((await runUpdate(dir, ['--yes'])).code).toBe(2);
    expect(read(dir, RESOLVE)).toBe(mine);
    expect(existsSync(path.join(dir, `${RESOLVE}${TEST_BRAND.sidecarSuffix}`))).toBe(true);
  });

  it('stays where the kit wrote it and somebody changed it before the plugin had the commands', async () => {
    const dir = oldProject('offered');
    const mine = `${read(await newProject(), HANDOFF)}\nOur own last line.\n`;
    writeFiles(dir, { [HANDOFF]: mine });
    await runUpdate(dir, ['--yes']);
    expect(read(dir, HANDOFF)).toBe(mine);
    await runUpdate(dir, ['--yes']);
    await runUninstall(dir, ['--yes']);
    expect(read(dir, HANDOFF)).toBe(mine);
    expect(filesUnder(dir).filter(isSkill)).toContain(HANDOFF);
  });
});

describe('a removal after the update', () => {
  it('leaves what a removal without the plugin leaves', async () => {
    const dir = oldProject('offered');
    await runUpdate(dir, ['--yes']);
    expect((await runUninstall(dir, ['--yes'])).code).toBe(0);
    const plain = await newProject();
    await runUninstall(plain, ['--yes']);
    expect(allOf(dir)).toEqual(allOf(plain));
  });
});

describe('a config that still names the plugin', () => {
  it.each([
    ['{"version":2,"preset":"small","skills":"plugin","offerPlugin":true}', '{"version":1,"preset":"small"}'],
    ['{"version":2,"preset":"small","skills":"plugin"}', '{"version":1,"preset":"small"}'],
    ['{"version":1,"preset":"small","skills":"plugin"}', '{"version":1,"preset":"small"}'],
    ['{"version":2,"skills":"local","preset":"small"}', '{"version":1,"preset":"small"}'],
    ['{"version":2,"preset":"small","skills":"both"}', '{"version":1,"preset":"small"}'],
    ['{"version":1,"preset":"small","offerPlugin":7}', '{"version":1,"preset":"small"}'],
    ['{"version":2,"preset":"small"}', '{"version":1,"preset":"small"}'],
    ['{"preset":"small"}', '{"preset":"small"}'],
  ])('is read without an error or a warning: %s', (text, current) => {
    expect(parseConfig(text)).toMatchObject({ current, warnings: [] });
  });

  it.each([
    '{"version":2,"preset":"small","skills":"plugin","skills":"local"}',
    '{"version":2,"offerPlugin":true,"preset":"small","offerPlugin":false,"skills":"plugin"}',
  ])('is read where a merge left a key that means nothing any more twice: %s', (twice) => {
    const current = '{"version":1,"preset":"small"}';
    expect(parseConfig(twice)).toMatchObject({ current, warnings: [] });
  });

  it('is refused where it names another key twice, since no edit can tell which one counts', () => {
    const twice = '{"version":2,\n"skills":"plugin",\n"preset":"small",\n"preset":"full"}';
    expect(() => parseConfig(twice)).toThrow(/line 4.*the key "preset" twice/u);
  });
});

describe('a file that still names a command with the plugin in front', () => {
  const MAP = 'docs/architecture.md';
  const FIRST_TASK = 'docs/features/first-task/MEMORY.md';
  const SAYS_OLD_NAMES = `take "${TEST_BRAND.pluginName}:" out of the command names in`;

  function projectWithOldNames(): string {
    const dir = oldProject('offered');
    edit(dir, CONFIG, (text) => text.replace('"small"', '"medium",\n  "modules": { "add": ["first-task"] }'));
    writeFiles(dir, {
      [MAP]: `# Map\n\nRun \`${LONG_NAME}update-map\` after a change.\n`,
      [FIRST_TASK]: `# First task\n\nRun \`${LONG_NAME}handoff\`.\n`,
    });
    return dir;
  }

  it('stays as it is, and is named once', async () => {
    const dir = projectWithOldNames();
    const before = [read(dir, MAP), read(dir, FIRST_TASK)];
    const text = said(await runUpdate(dir, ['--yes']));
    expect(text).toContain(SAYS_OLD_NAMES);
    const [, files = ''] = text.split(SAYS_OLD_NAMES);
    expect(files.split(';')[0]?.trim().split(', ').sort()).toEqual([MAP, FIRST_TASK].sort());
    expect([read(dir, MAP), read(dir, FIRST_TASK)]).toEqual(before);
    expect(said(await runUpdate(dir, ['--yes']))).not.toContain(SAYS_OLD_NAMES);
  });

  it('is not looked for where no file has such a name', async () => {
    const text = said(await runUpdate(oldProject('offered'), ['--yes']));
    expect(text).toContain(SAYS_MOVED);
    expect(text).not.toContain(SAYS_OLD_NAMES);
  });
});

describe('a project that had its commands as files', () => {
  it('changes nothing in its config and hears nothing of the plugin', async () => {
    const { dir } = fixtureCopy('ts-app');
    await runInit(dir, SMALL, { version: '0.3.2' });
    const before = JSON.parse(read(dir, CONFIG)) as Record<string, unknown>;
    const text = said(await runUpdate(dir, ['--yes']));
    const after = JSON.parse(read(dir, CONFIG)) as Record<string, unknown>;
    expect({ ...after, $schema: '' }).toEqual({ ...before, $schema: '' });
    expect(text).not.toContain(SAYS_MOVED);
    expect(text).not.toContain(SAYS_OFF);
  });
});
