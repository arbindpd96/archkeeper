import { describe, expect, it } from 'vitest';
import { parseConfig } from '../src/core/config.js';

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
