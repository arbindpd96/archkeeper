import { realpathSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  type ConfigAnswers,
  type ExistingConfig,
  nextConfig,
  readExistingConfig,
} from '../src/cli/project-config.js';
import { configVersionFor } from '../src/core/config-schema.js';
import { tempDir, writeFiles } from './helpers.js';
import { TEST_BRAND } from './kit-fixtures.js';

const CONFIG = `${TEST_BRAND.stateDir}/config.json`;
const VERSION = configVersionFor('local');
const WRITTEN = {
  $schema: 'https://example.com/old.schema.json',
  version: VERSION,
  preset: 'small',
  team: { owner: 'billing' },
  modules: { add: [], remove: [], note: 'kept on purpose' },
};
const SAME: ConfigAnswers = { preset: 'small', add: [], remove: [] };

function existingConfig(text: string): ExistingConfig {
  const dir = tempDir();
  writeFiles(dir, { [CONFIG]: text });
  const existing = readExistingConfig(realpathSync.native(dir), TEST_BRAND);
  if (existing === undefined) throw new Error('the config was not read');
  return existing;
}

describe('nextConfig', () => {
  it('leaves the file byte for byte when the answers match it', () => {
    const text = `${JSON.stringify(WRITTEN, null, 4)}\r\n`;
    const next = nextConfig(existingConfig(text), SAME, '2.0.0', TEST_BRAND);
    expect(next.changed).toBe(false);
    expect(next.text).toBe(text);
  });

  it('keeps unknown keys, $schema and extra modules keys when an answer changes', () => {
    const next = nextConfig(
      existingConfig(JSON.stringify(WRITTEN)),
      { ...SAME, preset: 'full' },
      '2.0.0',
      TEST_BRAND,
    );
    expect(next.changed).toBe(true);
    expect(JSON.parse(next.text)).toEqual({ ...WRITTEN, preset: 'full' });
  });
});

describe('nextConfig and the module options init records', () => {
  const recorded = { 'format-on-edit': { formatters: ['prettier'], linters: ['eslint'] } };

  it('changes no other byte: numbers no double holds, layout, line ends and the byte-order mark', () => {
    const own = '"team": { "big": 1E+400, "id": 123456789012345678901234567890,   "rate": 1.10 }';
    const first = `"version": ${String(VERSION)},\r\n    "preset": "small"`;
    const text = `${String.fromCodePoint(0xfeff)}{\r\n    ${first},\r\n    ${own}\r\n}\r\n`;
    const next = nextConfig(existingConfig(text), { ...SAME, options: recorded }, '2.0.0', TEST_BRAND);
    expect(next.changed).toBe(true);
    expect(next.config.options).toEqual(recorded);
    const [before, after] = next.text.split(own);
    expect(before).toBe(text.split(own)[0]);
    expect(after).toMatch(/^,\r\n {4}"options": \{\r\n {8}"format-on-edit"/u);
    expect(next.text.replaceAll('\r\n', '')).not.toContain('\n');
  });

  it('refuses to edit a config with a key written twice, whose first one no reader uses', () => {
    const version = `"version": ${String(VERSION)}`;
    const twice = existingConfig(`{ ${version}, "preset": "small", "preset": "medium" }`);
    const answers = { ...SAME, preset: 'full' };
    expect(() => nextConfig(twice, answers, '2.0.0', TEST_BRAND)).toThrow('the key "preset" twice');
  });

  it('adds them beside every option the user wrote, in their module and in others', () => {
    const options = { 'format-on-edit': { commands: [['node', 'x.mjs']] }, safety: { blockNoVerify: true } };
    const next = nextConfig(
      existingConfig(JSON.stringify({ ...WRITTEN, options })),
      { ...SAME, options: recorded },
      '2.0.0',
      TEST_BRAND,
    );
    expect(next.changed).toBe(true);
    expect(JSON.parse(next.text)).toEqual({
      ...WRITTEN,
      options: {
        'format-on-edit': { commands: [['node', 'x.mjs']], formatters: ['prettier'], linters: ['eslint'] },
        safety: { blockNoVerify: true },
      },
    });
  });

  it('starts a new config with them', () => {
    const next = nextConfig(undefined, { ...SAME, options: recorded }, '2.0.0', TEST_BRAND);
    expect(JSON.parse(next.text)).toMatchObject({ preset: 'small', options: recorded });
  });

  it('leaves the file byte for byte when it already holds them', () => {
    const text = `${JSON.stringify({ ...WRITTEN, options: recorded }, null, 4)}\n`;
    const next = nextConfig(existingConfig(text), { ...SAME, options: recorded }, '2.0.0', TEST_BRAND);
    expect(next.changed).toBe(false);
    expect(next.text).toBe(text);
  });
});
