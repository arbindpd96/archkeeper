import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { parseConfig } from '../src/core/config.js';
import { CONFIG_VERSION, configVersionFor } from '../src/core/config-schema.js';
import { editDocument } from '../src/core/json-entries.js';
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
    expect(versionIn(parsed.current, 'version')).toBe(configVersionFor('local'));
    if (versionIn(config, 'version') === configVersionFor('local')) expect(parsed.current).toBe(config);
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

/** The migrated text; throws with the problem where there is none. */
function migrated(text: string, from: unknown, format = FORMAT): string {
  const result = migrateText(text, from, format);
  if (!result.ok) throw new Error(result.finding.problem);
  return result.text;
}

describe('migrateText', () => {
  it.each([
    ['at the top', '{\n  "version": 1,\n  "old": "x",\n  "old": "y"\n}', 'line 4, column 3', '"old"'],
    ['in an object no step touches', '{ "version": 1, "a": { "b": 1, "b": 2 } }', 'line 1, column 32', '"b"'],
  ])('refuses a key written twice %s while a step is due', (_where, text, location, key) => {
    const result = migrateText(text, 1, FORMAT);
    if (result.ok) throw new Error('the text was migrated');
    expect(result.finding.location).toBe(location);
    expect(result.finding.problem).toContain(`the key ${key} twice in one object`);
    expect(migrated(text, 4)).toBe(text);
  });

  it('says which formats a step that throws was between', () => {
    const inside: FileFormat = {
      versionKey: 'version',
      steps: [(text) => editDocument(text, ['compose', 'specKit'], true)],
    };
    const result = migrateText('{ "version": 1, "compose": "yes" }', 1, inside);
    if (result.ok) throw new Error('the text was migrated');
    expect(result.finding.problem).toMatch(/^cannot be taken from format 1 to 2 \(.+\)$/u);
    expect(result.finding.hint).toContain('restore the file from git');
  });

  it.each([
    [1, '{ "version": 4, "new": "x" }'],
    [2, '{ "version": 4, "new": "x" }'],
    [3, '{ "version": 4, "old": "x" }'],
  ])('runs each step from version %i on, and no earlier one', (version, expected) => {
    expect(migrated(`{ "version": ${String(version)}, "old": "x" }`, version)).toBe(expected);
  });

  it.each([4, 5, 0, -1, 1.5, '1', null, undefined])('leaves a text of version %s as it is', (version) => {
    const text = '{ "old": 1 }';
    expect(migrated(text, version)).toBe(text);
  });

  it('adds the version to a text without one', () => {
    expect(JSON.parse(migrated('{\n  "old": "x"\n}\n', 1))).toEqual({ new: 'x', version: 4 });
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
      fc.property(layout, ({ before, after: others, value, from, gap, mark }) => {
        const taken = new Set(before.map(([key]) => key));
        const after = others.filter(([key]) => !taken.has(key));
        const text = (version: number, key: string): string => {
          const own = [`"version": ${String(version)}`, ...members(before)];
          const all = [...own, `"${key}": ${JSON.stringify(value)}`, ...members(after)];
          return `${mark}{${gap}${all.join(`,${gap}`)}${gap}}${gap}`;
        };
        expect(migrated(text(from, 'old'), from)).toBe(text(4, 'new'));
      }),
      { seed: 20261229, numRuns: 1000 },
    );
  });
});
