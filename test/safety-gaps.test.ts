import { describe, expect, it } from 'vitest';
import { entryHash, findEntry, parseDocument } from '../src/core/json-entries.js';
import { entryKey } from '../src/core/json-keys.js';
import { SETTINGS_FILE } from '../src/core/manifest-schema.js';
import { planInstall } from '../src/core/plan.js';
import { safetyGaps } from '../src/core/safety-gaps.js';
import { KIT, renderedKit } from './init-helpers.js';
import { applied, CONTEXT, snapshotOf, TEST_BRAND, textAt } from './plan-fixtures.js';

const SAFETY = KIT.modules.get('safety')?.manifest;
if (SAFETY === undefined) throw new Error('modules/safety is missing');
const INSTALL = planInstall(renderedKit(['base', 'safety']), snapshotOf(), undefined, CONTEXT);
const SETTINGS = textAt(applied(snapshotOf(), INSTALL), SETTINGS_FILE);
const GUARD_BASH = `hooks.PreToolUse ${TEST_BRAND.hookDir}/guard-bash.mjs`;

function withoutGuardBash(settings: string): string {
  const value = JSON.parse(settings) as { hooks: { PreToolUse: { hooks: { args: string[] }[] }[] } };
  value.hooks.PreToolUse = value.hooks.PreToolUse.filter(
    (group) => !group.hooks.some((handler) => handler.args.some((arg) => arg.endsWith('/guard-bash.mjs'))),
  );
  return JSON.stringify(value);
}

describe('safetyGaps (#40, ADR-0014)', () => {
  it('finds no gap in the settings a fresh install leaves', () => {
    expect(
      safetyGaps({ safety: SAFETY, options: {}, settings: SETTINGS, lock: INSTALL.lock }, TEST_BRAND),
    ).toEqual([]);
  });

  it('names a deny rule that removed[] lists, so update never adds it back', () => {
    const removed = [{ path: SETTINGS_FILE, key: 'permissions.deny Bash(rm -rf:*)' }];
    const lock = { ...INSTALL.lock, removed };
    expect(safetyGaps({ safety: SAFETY, options: {}, settings: SETTINGS, lock }, TEST_BRAND)).toEqual([
      { name: 'Bash(rm -rf:*)', key: 'permissions.deny Bash(rm -rf:*)', why: 'removed' },
    ]);
  });

  it('names a guard registration the settings lack', () => {
    expect(
      safetyGaps(
        { safety: SAFETY, options: {}, settings: withoutGuardBash(SETTINGS), lock: INSTALL.lock },
        TEST_BRAND,
      ),
    ).toEqual([{ name: 'guard-bash', key: GUARD_BASH, why: 'missing' }]);
  });

  it('names nothing that the safety optOut option lists', () => {
    const options = { optOut: ['guard-bash', 'Bash(rm -rf:*)'] };
    const lock = {
      ...INSTALL.lock,
      removed: [{ path: SETTINGS_FILE, key: 'permissions.deny Bash(rm -rf:*)' }],
    };
    expect(
      safetyGaps({ safety: SAFETY, options, settings: withoutGuardBash(SETTINGS), lock }, TEST_BRAND),
    ).toEqual([]);
  });

  it('names every deny rule and guard of a project with no settings, or settings that are not an object', () => {
    const names = [...(SAFETY.permissions.deny ?? []), 'guard-bash', 'guard-secrets'];
    for (const settings of [undefined, '[]', '{ not json']) {
      const gaps = safetyGaps({ safety: SAFETY, options: {}, settings, lock: INSTALL.lock }, TEST_BRAND);
      expect(gaps.map((gap) => gap.name)).toEqual(names);
      expect(gaps.every((gap) => gap.why === 'missing')).toBe(true);
    }
  });

  it('names every guard while the settings set disableAllHooks, which turns off every project hook', () => {
    const settings = SETTINGS.replace('{\n', '{\n  "disableAllHooks": true,\n');
    expect(safetyGaps({ safety: SAFETY, options: {}, settings, lock: INSTALL.lock }, TEST_BRAND)).toEqual([
      { name: 'guard-bash', key: GUARD_BASH, why: 'disabled' },
      {
        name: 'guard-secrets',
        key: `hooks.PreToolUse ${TEST_BRAND.hookDir}/guard-secrets.mjs`,
        why: 'disabled',
      },
    ]);
  });

  it("names a guard whose registration is neither the kit's nor the one the lock records", () => {
    const settings = SETTINGS.replace('"matcher": "Bash"', '"matcher": "Nothing"');
    expect(safetyGaps({ safety: SAFETY, options: {}, settings, lock: INSTALL.lock }, TEST_BRAND)).toEqual([
      { name: 'guard-bash', key: GUARD_BASH, why: 'changed' },
    ]);
  });

  it('says when only the lock vouches for a registration, as after an upgrade or a change to both', () => {
    const settings = SETTINGS.replace(/(guard-bash\.mjs"\s*\],\s*"timeout": )10/, '$120');
    const found = findEntry(parseDocument(SETTINGS_FILE, settings), entryKey(GUARD_BASH));
    if (found === undefined) throw new Error('the settings lack guard-bash');
    const owned = new Map(INSTALL.lock.json.get(SETTINGS_FILE)).set(GUARD_BASH, entryHash(found.node));
    const lock = { ...INSTALL.lock, json: new Map(INSTALL.lock.json).set(SETTINGS_FILE, owned) };
    expect(safetyGaps({ safety: SAFETY, options: {}, settings, lock }, TEST_BRAND)).toEqual([
      { name: 'guard-bash', key: GUARD_BASH, why: 'vouched' },
    ]);
    expect(safetyGaps({ safety: SAFETY, options: {}, settings, lock: INSTALL.lock }, TEST_BRAND)).toEqual([
      { name: 'guard-bash', key: GUARD_BASH, why: 'changed' },
    ]);
  });
});
