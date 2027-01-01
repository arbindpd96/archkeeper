import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import type { DoctorFinding } from '../src/core/doctor/finding.js';
import { catalogOwnership } from '../src/core/ownable.js';
import { offerClashes } from '../src/core/plugin-offer.js';
import { pluginCommands, pluginRepository, skillsPluginId } from '../src/core/skill-delivery.js';
import { installAt, installed } from './doctor-install-helpers.js';
import { fixtureCopy, writeFiles } from './helpers.js';
import { type InitRan, type InitSetup, runInit, runUninstall, runUpdate } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { CONFIG, edit, LOCK, NEXT, read, SETTINGS } from './update-helpers.js';

const LOCAL_SETTINGS = '.claude/settings.local.json';
const NAME = TEST_BRAND.marketplaceName;
const PLUGIN = skillsPluginId(TEST_BRAND);
const OWN = { source: { source: 'github', repo: pluginRepository(TEST_BRAND) } };
const FOREIGN = { source: { source: 'github', repo: 'example-test/other' } };
const TO_PLUGIN = ['--yes', '--skills', 'plugin'];
const TO_LOCAL = ['--yes', '--skills', 'local'];
const OFFER = [...TO_PLUGIN, '--offer-plugin'];
const [, INSTALL] = pluginCommands(TEST_BRAND, true);
const QUESTION = "Offer the plugin with the kit's skills to everyone";
const OTHER_SOURCE = `names another source for the marketplace ${NAME}`;

interface Settings {
  readonly extraKnownMarketplaces?: Readonly<Record<string, unknown>>;
  readonly enabledPlugins?: Readonly<Record<string, unknown>>;
}

const settingsOf = (dir: string): Settings => JSON.parse(read(dir, SETTINGS)) as Settings;
const configOf = (dir: string): unknown => JSON.parse(read(dir, CONFIG));

async function project(args: readonly string[], settings?: object): Promise<string> {
  const { dir } = fixtureCopy('ts-app');
  if (settings !== undefined) writeFiles(dir, { [SETTINGS]: `${JSON.stringify(settings, null, 2)}\n` });
  expect((await runInit(dir, [...args])).code).toBe(0);
  return dir;
}

function change(dir: string, values: object): void {
  edit(dir, SETTINGS, (text) => JSON.stringify({ ...(JSON.parse(text) as object), ...values }, null, 2));
}

function expectNoOffer(dir: string): void {
  expect(read(dir, SETTINGS)).not.toContain('extraKnownMarketplaces');
  expect(read(dir, SETTINGS)).not.toContain('enabledPlugins');
}

describe('init --offer-plugin', () => {
  it('writes the marketplace and the plugin, owned by the lock, and says what a teammate gets', async () => {
    const { dir } = fixtureCopy('ts-app');
    const ran = await runInit(dir, OFFER);
    expect(settingsOf(dir)).toMatchObject({
      extraKnownMarketplaces: { [NAME]: OWN },
      enabledPlugins: { [PLUGIN]: true },
    });
    expect(configOf(dir)).toMatchObject({ skills: 'plugin', offerPlugin: true });
    const lock = JSON.parse(read(dir, LOCK)) as { json: Record<string, Record<string, string>> };
    expect(Object.keys(lock.json[SETTINGS] ?? {})).toEqual(
      expect.arrayContaining([`extraKnownMarketplaces ${NAME}`, `enabledPlugins ${PLUGIN}`]),
    );
    expect(ran.stdout).toContain(
      `With ${SETTINGS} committed, Claude Code adds the marketplace for a teammate once they have trusted`,
    );
    expect(ran.stdout).toContain(`then ${INSTALL}`);
    expect(ran.stdout).toContain(
      'The second command installs the plugin; /reload-plugins loads it for a session',
    );
  });

  it('asks for one commit, not two, where git sees what init wrote', async () => {
    const ran = await runInit(fixtureCopy('ts-app').dir, OFFER, { git: 'dirty' });
    expect(ran.stdout.match(/^ +\d+\. Commit .*$/gm)).toEqual([
      '  3. Commit what setup wrote, so your team gets it too, then restart Claude Code.',
    ]);
  });

  it('writes nothing of it for --yes alone', async () => {
    const dir = await project(TO_PLUGIN);
    expectNoOffer(dir);
    expect(configOf(dir)).not.toHaveProperty('offerPlugin');
  });

  it('without it the install command is for one person, not for the shared settings', async () => {
    const { dir } = fixtureCopy('ts-app');
    const ran = await runInit(dir, [...TO_PLUGIN, '--no-offer-plugin']);
    expect(ran.stdout).toContain(INSTALL.replace('project', 'local'));
    expect(ran.stdout).not.toContain('--scope project');
  });

  it('is refused while the skills are files of the project', async () => {
    const { dir } = fixtureCopy('ts-app');
    const ran = await runInit(dir, ['--yes', '--offer-plugin']);
    expect(ran.code).not.toBe(0);
    expect(ran.stderr).toContain('add --skills plugin');
    expect(existsSync(path.join(dir, CONFIG))).toBe(false);
  });
});

describe('the question', () => {
  const ask = async (dir: string, answer: boolean | undefined): Promise<InitRan> => {
    const setup: InitSetup = { interactive: true, answers: [answer, 'no', true] };
    return runInit(dir, ['--preset', 'small', '--skills', 'plugin'], setup);
  };
  const asked = ({ asked: questions }: InitRan): number =>
    questions.filter((question) => question.startsWith(QUESTION)).length;

  it.each([true, false])('is asked once, offers no first, and keeps the answer %s', async (answer) => {
    const { dir } = fixtureCopy('ts-app');
    const first = await ask(dir, answer);
    expect(asked(first)).toBe(1);
    expect(first.defaults[first.asked.findIndex((question) => question.startsWith(QUESTION))]).toBe(false);
    expect(configOf(dir)).toMatchObject({ offerPlugin: answer });
    expect(settingsOf(dir).enabledPlugins?.[PLUGIN]).toBe(answer ? true : undefined);
    expect(asked(await ask(dir, true))).toBe(0);
  });

  it('names the repository and says that whoever controls it decides', async () => {
    const { dir } = fixtureCopy('ts-app');
    const question = (await ask(dir, false)).asked.find((text) => text.startsWith(QUESTION));
    expect(question).toContain(`adds github.com/${pluginRepository(TEST_BRAND)} as a source of plugins`);
    expect(question).toContain('Whoever controls that repository decides what they get.');
  });

  it('writes nothing when it is cancelled', async () => {
    const { dir } = fixtureCopy('ts-app');
    expect((await ask(dir, undefined)).stdout).toContain('Cancelled. Nothing was written.');
    expect(existsSync(path.join(dir, CONFIG))).toBe(false);
  });
});

describe('taking the offer back', () => {
  it('leaves the settings as they are without it, byte for byte', async () => {
    const without = read(await project(TO_PLUGIN), SETTINGS);
    const dir = await project(OFFER);
    await runInit(dir, ['--yes', '--no-offer-plugin']);
    expect(read(dir, SETTINGS)).toBe(without);
    expect(configOf(dir)).toMatchObject({ skills: 'plugin', offerPlugin: false });
  });

  it('names an entry it keeps, such as one with automatic updates on', async () => {
    const dir = await project(OFFER);
    const mine = { extraKnownMarketplaces: { [NAME]: { ...OWN, autoUpdate: true } } };
    change(dir, mine);
    const ran = await runInit(dir, ['--yes', '--no-offer-plugin']);
    expect(settingsOf(dir)).toMatchObject(mine);
    expect(settingsOf(dir).enabledPlugins).toBeUndefined();
    expect(ran.stderr).toContain(`extraKnownMarketplaces ${NAME}: the kit no longer writes it, but the user`);
    expect((await runInit(await project(OFFER), ['--yes', '--no-offer-plugin'])).stderr).not.toContain(
      'kept',
    );
  });

  it.each([
    [
      'on its own line, with a comma after it',
      '{\n    "team": { "source": { "source": "github", "repo": "a/b" }, },\n  }',
    ],
    [
      'between comments',
      '{\n    // ours\n    "team": { "source": { "source": "github", "repo": "a/b" } } // keep\n  }',
    ],
  ])('leaves the layout of a marketplace beside it: %s', async (_name, marketplaces) => {
    const { dir } = fixtureCopy('ts-app');
    writeFiles(dir, { [SETTINGS]: `{\n  "extraKnownMarketplaces": ${marketplaces}\n}\n` });
    const neighbour = /"team".*/u.exec(marketplaces)?.[0] ?? '';
    await runInit(dir, TO_PLUGIN);
    const without = read(dir, SETTINGS);
    await runInit(dir, OFFER);
    expect(read(dir, SETTINGS)).toContain(NAME);
    expect(read(dir, SETTINGS)).toContain(neighbour);
    await runInit(dir, ['--yes', '--no-offer-plugin']);
    expect(read(dir, SETTINGS)).toBe(without);
  });

  it('comes with a change back to local skills, in the config too', async () => {
    const dir = await project(OFFER);
    await runInit(dir, TO_LOCAL);
    expectNoOffer(dir);
    expect(read(dir, CONFIG)).not.toContain('offerPlugin');
  });

  it('works through the config and update, which otherwise keeps the offer', async () => {
    const dir = await project(OFFER);
    await runUpdate(dir, ['--yes'], NEXT);
    expect(settingsOf(dir).enabledPlugins).toEqual({ [PLUGIN]: true });
    edit(dir, CONFIG, (text) => text.replace('"offerPlugin": true', '"offerPlugin": false'));
    await runUpdate(dir, ['--yes'], NEXT);
    expectNoOffer(dir);
  });

  it('leaves every other marketplace and plugin, in uninstall too', async () => {
    const others = {
      extraKnownMarketplaces: { team: FOREIGN },
      enabledPlugins: { 'lint@team': true },
    };
    const dir = await project(OFFER, others);
    expect(settingsOf(dir).enabledPlugins).toEqual({ 'lint@team': true, [PLUGIN]: true });
    await runUninstall(dir, ['--yes']);
    expect(JSON.parse(read(dir, SETTINGS))).toEqual(others);
  });

  it('leaves a marketplace that was there before, though it is the same as the kit writes', async () => {
    const dir = await project(OFFER, { extraKnownMarketplaces: { [NAME]: OWN } });
    await runInit(dir, TO_LOCAL);
    expect(settingsOf(dir).extraKnownMarketplaces).toEqual({ [NAME]: OWN });
    expect(settingsOf(dir).enabledPlugins).toBeUndefined();
  });
});

describe('settings that stand against the offer', () => {
  it.each([
    ['another repository', { extraKnownMarketplaces: { [NAME]: FOREIGN } }, OTHER_SOURCE],
    [
      'a branch of ours',
      { extraKnownMarketplaces: { [NAME]: { source: { ...OWN.source, ref: 'x' } } } },
      OTHER_SOURCE,
    ],
    ['no source', { extraKnownMarketplaces: { [NAME]: null } }, OTHER_SOURCE],
    ['the other name of the key', { additionalMarketplaces: { [NAME]: FOREIGN } }, OTHER_SOURCE],
    [
      'another marketplace there',
      { additionalMarketplaces: { team: FOREIGN } },
      'has additionalMarketplaces',
    ],
    ['the plugin off', { enabledPlugins: { [PLUGIN]: false } }, `switches the plugin ${PLUGIN} off`],
    ['the plugin at null', { enabledPlugins: { [PLUGIN]: null } }, `switches the plugin ${PLUGIN} off`],
  ])('keep both entries out and stay as they are: %s', async (_name, settings, words) => {
    const { dir } = fixtureCopy('ts-app');
    writeFiles(dir, { [SETTINGS]: JSON.stringify(settings, null, 2) });
    const ran = await runInit(dir, OFFER);
    const after = settingsOf(dir);
    expect(after).toMatchObject(settings);
    expect(after.enabledPlugins?.[PLUGIN]).not.toBe(true);
    if (!('extraKnownMarketplaces' in settings)) expect(after.extraKnownMarketplaces).toBeUndefined();
    expect(ran.stderr).toContain(words);
    expect((await runUpdate(dir, ['--yes'], NEXT)).stderr).toContain(words);
    expect(settingsOf(dir)).toMatchObject(settings);
  });

  it('take the kit entry out again once the marketplace leads elsewhere', async () => {
    const dir = await project(OFFER);
    change(dir, { extraKnownMarketplaces: { [NAME]: FOREIGN } });
    await runUpdate(dir, ['--yes'], NEXT);
    expect(settingsOf(dir).extraKnownMarketplaces).toEqual({ [NAME]: FOREIGN });
    expect(settingsOf(dir).enabledPlugins).toBeUndefined();
  });

  it('get no commands that would install from the other source', async () => {
    const { dir } = fixtureCopy('ts-app');
    writeFiles(dir, { [LOCAL_SETTINGS]: JSON.stringify({ extraKnownMarketplaces: { [NAME]: FOREIGN } }) });
    const ran = await runInit(dir, OFFER);
    expect(ran.stderr).toContain(`${LOCAL_SETTINGS} ${OTHER_SOURCE}`);
    expect(ran.stdout).not.toContain(INSTALL);
  });

  it('count only for one person in their own settings', async () => {
    const { dir } = fixtureCopy('ts-app');
    writeFiles(dir, { [LOCAL_SETTINGS]: JSON.stringify({ enabledPlugins: { [PLUGIN]: false } }) });
    const ran = await runInit(dir, OFFER);
    expect(settingsOf(dir).enabledPlugins).toEqual({ [PLUGIN]: true });
    expect(ran.stderr).toContain(`${LOCAL_SETTINGS} switches the plugin ${PLUGIN} off`);
  });
});

describe('INS-19 in doctor', () => {
  const NAME_HERE = BRAND.marketplaceName;
  const found = (dir: string): DoctorFinding[] => installAt(dir).findings.filter(({ id }) => id === 'INS-19');

  it('warns of another source under our name, though the skills are local', async () => {
    const dir = await installed();
    expect(found(dir)).toEqual([]);
    change(dir, { extraKnownMarketplaces: { [NAME_HERE]: FOREIGN } });
    expect(found(dir)).toMatchObject([{ severity: 'warn', file: SETTINGS }]);
    expect(found(dir)[0]?.problem).toContain(`names another source for the marketplace ${NAME_HERE}`);
  });

  it('keeps INS-16 from naming the install commands then', async () => {
    const dir = await installed();
    await runInit(dir, TO_PLUGIN, { brand: BRAND });
    const missing = (): DoctorFinding[] => installAt(dir).findings.filter(({ id }) => id === 'INS-16');
    expect(missing()).toHaveLength(1);
    expect(missing()[0]?.fix).toContain('--scope local');
    await runInit(dir, OFFER, { brand: BRAND });
    expect(missing()[0]?.fix).toContain('--scope project');
    change(dir, { extraKnownMarketplaces: { [NAME_HERE]: FOREIGN } });
    expect(missing()).toEqual([]);
  });

  it('notes an offer that someone switched off, and says nothing of one that stands', async () => {
    const dir = await installed();
    await runInit(dir, OFFER, { brand: BRAND });
    expect(found(dir)).toEqual([]);
    change(dir, { enabledPlugins: { [skillsPluginId(BRAND)]: false } });
    expect(found(dir)).toMatchObject([{ severity: 'info', file: SETTINGS }]);
  });
});

describe('offerClashes', () => {
  const foreign = (text: string): boolean[] =>
    offerClashes(SETTINGS, text, TEST_BRAND).map(({ isForeign }) => isForeign);

  it('finds nothing in the settings the kit writes, or in none', () => {
    const own = { extraKnownMarketplaces: { [NAME]: { ...OWN, autoUpdate: true } } };
    expect(foreign(JSON.stringify({ ...own, enabledPlugins: { [PLUGIN]: true } }))).toEqual([]);
    expect(offerClashes(SETTINGS, undefined, TEST_BRAND)).toEqual([]);
  });

  it.each(['[]', '"x"', '{', '{"extraKnownMarketplaces":[1],"enabledPlugins":7}'])('survives %s', (text) => {
    expect(foreign(text)).toEqual([]);
  });

  it('reads the last of a key written twice', () => {
    const entry = (value: unknown): string => `"${NAME}":${JSON.stringify(value)}`;
    expect(foreign(`{"extraKnownMarketplaces":{${entry(OWN)},${entry(FOREIGN)}}}`)).toEqual([true]);
  });
});

describe('ownership', () => {
  it('covers the entries under a legacy name, and no other marketplace or plugin', () => {
    const { owns: ownable } = catalogOwnership([], { ...TEST_BRAND, legacySlugs: ['oldkit'] });
    for (const name of [NAME, 'oldkit']) {
      expect(ownable(SETTINGS, `extraKnownMarketplaces ${name}`)).toBe(true);
    }
    expect(ownable(SETTINGS, 'enabledPlugins oldkit@oldkit')).toBe(true);
    expect(ownable(SETTINGS, 'extraKnownMarketplaces team')).toBe(false);
    expect(ownable(SETTINGS, `enabledPlugins lint@${NAME}`)).toBe(false);
  });
});
