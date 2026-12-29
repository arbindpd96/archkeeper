import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { parseConfig } from '../src/core/config.js';
import { CONFIG_VERSION } from '../src/core/config-schema.js';
import { readLock, serializeLock } from '../src/core/lock.js';
import { LOCKFILE_VERSION } from '../src/core/lock-schema.js';
import { type FileFormat, migrateText } from '../src/core/migrate/chain.js';
import { renamedKey, WRITTEN } from './migrate-helpers.js';

const KIT = { name: BRAND.npmName, version: '99.0.0' };

const versionIn = (text: string, key: string): unknown => (JSON.parse(text) as Record<string, unknown>)[key];

describe('the files each release wrote', () => {
  it.each(WRITTEN)('reads the config of $release, $setup, in the current format', ({ config }) => {
    const parsed = parseConfig(config);
    expect(parsed.warnings).toEqual([]);
    expect(versionIn(parsed.current, 'version')).toBe(CONFIG_VERSION);
    if (versionIn(config, 'version') === CONFIG_VERSION) expect(parsed.current).toBe(config);
  });

  it.each(WRITTEN)('reads the lock of $release, $setup, and writes the current format', ({ lock }) => {
    const read = readLock(lock, KIT);
    if (read.conflicted) throw new Error('the lock has no conflict');
    const written = serializeLock(read.lock);
    expect(versionIn(written, 'lockfileVersion')).toBe(LOCKFILE_VERSION);
    if (versionIn(lock, 'lockfileVersion') === LOCKFILE_VERSION) expect(written).toBe(lock);
  });

  it('cover every version there has been, so that a new step comes with the files it migrates', () => {
    const versions = (texts: readonly string[], key: string): unknown[] =>
      [...new Set(texts.map((text) => versionIn(text, key)))].sort();
    const upTo = (current: number): number[] => Array.from({ length: current }, (_, index) => index + 1);
    const configs = versions(
      [...WRITTEN.map(({ config }) => config), `{"version":${String(CONFIG_VERSION)}}`],
      'version',
    );
    const locks = versions(
      [...WRITTEN.map(({ lock }) => lock), `{"lockfileVersion":${String(LOCKFILE_VERSION)}}`],
      'lockfileVersion',
    );
    expect(configs).toEqual(upTo(CONFIG_VERSION));
    expect(locks).toEqual(upTo(LOCKFILE_VERSION));
  });
});

const FORMAT: FileFormat = {
  versionKey: 'version',
  steps: [(text) => text, renamedKey('old', 'new'), (text) => text],
};

describe('migrateText', () => {
  it.each([
    [1, '{ "version": 4, "new": "x" }'],
    [2, '{ "version": 4, "new": "x" }'],
    [3, '{ "version": 4, "old": "x" }'],
  ])('runs each step from version %i on, and no earlier one', (version, expected) => {
    expect(migrateText(`{ "version": ${String(version)}, "old": "x" }`, version, FORMAT)).toBe(expected);
  });

  it.each([4, 5, 0, -1, 1.5, '1', null, undefined])('leaves a text of version %s as it is', (version) => {
    const text = '{ "old": 1 }';
    expect(migrateText(text, version, FORMAT)).toBe(text);
  });

  it('adds the version to a text without one', () => {
    expect(JSON.parse(migrateText('{\n  "old": "x"\n}\n', 1, FORMAT))).toEqual({ new: 'x', version: 4 });
  });

  it('loses no byte the user wrote: key, value, order, layout, line end or byte-order mark', () => {
    const own = fc.uniqueArray(fc.tuple(fc.string({ unit: 'binary' }), fc.jsonValue()), {
      selector: ([key]) => key,
      maxLength: 6,
    });
    const layout = fc.record({
      before: own,
      after: own,
      value: fc.jsonValue(),
      from: fc.integer({ min: 1, max: 2 }),
      gap: fc.constantFrom('', ' ', '\n', '\n  ', '\n\t', '\r\n    '),
      mark: fc.constantFrom('', String.fromCodePoint(0xfeff)),
    });
    const kits = new Set(['version', 'old', 'new']);
    const members = (entries: readonly (readonly [string, unknown])[]): string[] =>
      entries
        .filter(([key]) => !kits.has(key))
        .map(([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`);
    fc.assert(
      fc.property(layout, ({ before, after, value, from, gap, mark }) => {
        const text = (version: number, key: string): string => {
          const own = [`"version": ${String(version)}`, ...members(before)];
          const all = [...own, `"${key}": ${JSON.stringify(value)}`, ...members(after)];
          return `${mark}{${gap}${all.join(`,${gap}`)}${gap}}${gap}`;
        };
        expect(migrateText(text(from, 'old'), from, FORMAT)).toBe(text(4, 'new'));
      }),
      { seed: 20261229, numRuns: 1000 },
    );
  });
});
