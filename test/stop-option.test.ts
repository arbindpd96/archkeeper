import { describe, expect, it } from 'vitest';
import { stopCommand } from '../src/cli/stop-option.js';
import { parseConfig } from '../src/core/config.js';
import { TEST_BRAND } from './kit-fixtures.js';

const configWith = (options: object): ReturnType<typeof parseConfig>['config'] =>
  parseConfig(JSON.stringify({ preset: 'full', options }), TEST_BRAND).config;

describe('stopCommand', () => {
  it('keeps a config that does not say apart from a recorded no', () => {
    expect(stopCommand(undefined)).toBeUndefined();
    expect(stopCommand(configWith({}))).toBeUndefined();
    expect(stopCommand(configWith({ 'stop-check': {} }))).toBeUndefined();
    expect(stopCommand(configWith({ 'stop-check': { 'checks.stop': [] } }))).toEqual([]);
  });

  it('gives the command as the config holds it', () => {
    const command = ['npm', 'run', 'test'];
    expect(stopCommand(configWith({ 'stop-check': { 'checks.stop': command } }))).toEqual(command);
  });

  it.each([{ value: 'npm test' }, { value: 7 }, { value: true }, { value: [['npm', 'test']] }])(
    'runs nothing for $value, and does not take it for an open question',
    ({ value }) => {
      expect(stopCommand(configWith({ 'stop-check': { 'checks.stop': value } }))).toEqual([]);
    },
  );
});
