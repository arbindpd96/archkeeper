import { describe, expect, it } from 'vitest';
import { LINTERS } from '../src/core/lint-configs.js';
import { packageManifest, tomlTable } from '../src/core/project-manifests.js';

const BROKEN_TOML: readonly (readonly [what: string, text: string])[] = [
  ['an open table', '[tool'],
  ['a key twice', 'a = 1\na = 2'],
  ['a code point that does not exist', 'a = "\\UFFFFFFFF"'],
  ['half a surrogate pair', 'a = "\\uD800"'],
  ['a number that is too large', 'a = 99999999999999999999'],
  ['lists far inside each other', `a = ${'['.repeat(100_000)}`],
  ['tables far inside each other', `a = ${'{a='.repeat(100_000)}`],
  ['a zero byte', 'a = "\0"'],
];

describe('tomlTable', () => {
  it('gives the table of a valid text', () => {
    expect(tomlTable('[tool.ruff]\nline-length = 100')).toEqual({ tool: { ruff: { 'line-length': 100 } } });
    expect(tomlTable('')).toEqual({});
  });

  it.each(BROKEN_TOML)('gives undefined for %s', (_what, text) => {
    expect(tomlTable(text)).toBeUndefined();
  });
});

describe("the Ruff linter's reading of a pyproject.toml", () => {
  const ruff = LINTERS.find(({ name }) => name === 'Ruff');

  it.each(BROKEN_TOML)('is unread for %s', (_what, text) => {
    expect(ruff?.setupIn('pyproject.toml', text)).toBe('unread');
  });
});

describe('packageManifest', () => {
  it('gives the object of a text, and undefined for anything else', () => {
    expect(packageManifest('{"name":"shop"}')).toEqual({ name: 'shop' });
    expect(packageManifest('[]')).toBeUndefined();
    expect(packageManifest('{')).toBeUndefined();
    expect(packageManifest('')).toBeUndefined();
  });
});
