import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import type { DoctorFinding } from '../src/core/doctor/finding.js';
import { catalogOwnership } from '../src/core/ownable.js';
import { offerClashes } from '../src/core/plugin-offer.js';
import { pluginRepository, skillsPluginId } from '../src/core/skill-delivery.js';
import { installAt, installed } from './doctor-install-helpers.js';
import { fixtureCopy, writeFiles } from './helpers.js';
import { runInit, runUninstall, runUpdate } from './init-helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';
import { oldProject } from './plugin-commands-helpers.js';
import { edit, NEXT, read, SETTINGS } from './update-helpers.js';

const NAME = TEST_BRAND.marketplaceName;
const PLUGIN = skillsPluginId(TEST_BRAND);
const OWN = { source: { source: 'github', repo: pluginRepository(TEST_BRAND) } };
const FOREIGN = { source: { source: 'github', repo: 'example-test/other' } };
const OTHER_SOURCE = `names another source for the marketplace ${NAME}`;

function change(dir: string, values: object): void {
  edit(dir, SETTINGS, (text) => JSON.stringify({ ...(JSON.parse(text) as object), ...values }, null, 2));
}

describe('another source under the name of the kit’s marketplace', () => {
  it.each([
    ['another repository', { extraKnownMarketplaces: { [NAME]: FOREIGN } }],
    ['a branch of ours', { extraKnownMarketplaces: { [NAME]: { source: { ...OWN.source, ref: 'x' } } } }],
    ['no source', { extraKnownMarketplaces: { [NAME]: null } }],
    ['the other name of the key', { additionalMarketplaces: { [NAME]: FOREIGN } }],
  ])('is named by init and update, and stays as it is: %s', async (_name, settings) => {
    const { dir } = fixtureCopy('ts-app');
    writeFiles(dir, { [SETTINGS]: JSON.stringify(settings, null, 2) });
    expect((await runInit(dir, ['--yes'])).stderr).toContain(OTHER_SOURCE);
    expect((await runUpdate(dir, ['--yes'], NEXT)).stderr).toContain(OTHER_SOURCE);
    expect(JSON.parse(read(dir, SETTINGS))).toMatchObject(settings);
  });

  it('is INS-19 in doctor', async () => {
    const dir = await installed();
    const found = (): DoctorFinding[] => installAt(dir).findings.filter(({ id }) => id === 'INS-19');
    expect(found()).toEqual([]);
    change(dir, { extraKnownMarketplaces: { [BRAND.marketplaceName]: FOREIGN } });
    expect(found()).toMatchObject([{ severity: 'warn', file: SETTINGS }]);
    expect(found()[0]?.problem).toContain(
      `names another source for the marketplace ${BRAND.marketplaceName}`,
    );
  });
});

describe('offerClashes', () => {
  const foreign = (text: string): boolean[] =>
    offerClashes(SETTINGS, text, TEST_BRAND).map(({ isForeign }) => isForeign);

  it('finds nothing in the settings the kit wrote, or in none', () => {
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

describe('ownership of the offer', () => {
  it('covers the entries under a legacy name, and no other marketplace or plugin', () => {
    const { owns: ownable } = catalogOwnership([], { ...TEST_BRAND, legacySlugs: ['oldkit'] });
    for (const name of [NAME, 'oldkit']) {
      expect(ownable(SETTINGS, `extraKnownMarketplaces ${name}`)).toBe(true);
    }
    expect(ownable(SETTINGS, 'enabledPlugins oldkit@oldkit')).toBe(true);
    expect(ownable(SETTINGS, 'extraKnownMarketplaces team')).toBe(false);
    expect(ownable(SETTINGS, `enabledPlugins lint@${NAME}`)).toBe(false);
  });

  it('leaves every other marketplace and plugin in uninstall', async () => {
    const dir = oldProject('offered');
    const plugins = { 'lint@team': true, [PLUGIN]: true };
    change(dir, { extraKnownMarketplaces: { team: FOREIGN, [NAME]: OWN }, enabledPlugins: plugins });
    await runUninstall(dir, ['--yes']);
    expect(JSON.parse(read(dir, SETTINGS))).toEqual({
      extraKnownMarketplaces: { team: FOREIGN },
      enabledPlugins: { 'lint@team': true },
    });
  });
});
