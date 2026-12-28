import { describe, expect, it } from 'vitest';
import { bashDecision } from './hook-helpers.js';
import { DANGEROUS, type Decision, HARMLESS } from './quiet-guard-samples.js';

const STRICTNESS: readonly Decision[] = ['allow', 'ask', 'deny'];

describe('guard-bash on everyday harmless commands', () => {
  it.each(HARMLESS)('%s (was %s, now %s)', (command, _before, after) => {
    expect(bashDecision(command)).toBe(after);
  });

  it('asks less often than before', () => {
    const asked = (column: 1 | 2): number => HARMLESS.filter((sample) => sample[column] === 'ask').length;
    expect(asked(2)).toBeLessThan(asked(1));
  });
});

describe('guard-bash on dangerous or unprovable commands', () => {
  it.each(DANGEROUS)('%s (was %s, now %s)', (command, _before, after) => {
    expect(bashDecision(command)).toBe(after);
  });

  it('decides none of them more weakly than before', () => {
    const weakened = DANGEROUS.filter(
      ([, before, after]) => STRICTNESS.indexOf(after) < STRICTNESS.indexOf(before),
    );
    expect(weakened).toEqual([]);
  });

  it.each(['-XDELETE', '--method=DELETE', 'o/r -X DELETE', '../../user', '; rm -rf ~'])(
    'reads a quoted endpoint the same whatever the variable holds: %s',
    (value) => {
      expect(bashDecision(`gh api 'repos/${value}'`)).toBe('allow');
    },
  );
});
