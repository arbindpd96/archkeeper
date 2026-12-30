import { describe, expect, it } from 'vitest';
import { planImport } from '../src/core/tokens/import.js';

const weight = { $type: 'fontWeight', $value: 1 };
const number = { $type: 'number', $value: 1 };

/** An object with `count` members. */
const many = (count: number, member: unknown): object =>
  Object.fromEntries(Array.from({ length: count }, (_, index) => [`t${String(index)}`, member]));

/** An object below `depth` groups. */
const nested = (depth: number, inside: object): object =>
  Array.from({ length: depth }).reduce<object>((inner) => ({ d: inner }), inside);

/** How an import ends, which has to be within a few seconds: with a plan, or refused as too much. */
function endOf(ours: string, theirs: string): string {
  const start = performance.now();
  const plan = planImport(ours, theirs);
  expect(performance.now() - start).toBeLessThan(5000);
  const end = plan.ok ? 'planned' : plan.reason;
  expect(['planned', 'too-much']).toContain(end);
  return end;
}

describe('the work of planning an import', () => {
  it.each<[string, unknown, unknown]>([
    ['change', many(10_000, number), many(10_000, { ...number, $value: 2 })],
    [
      'would get another type',
      { g: { $type: 'number', x: { $value: 1 } } },
      { g: many(10_000, { $value: 1 }) },
    ],
    ['refer to one that would', { brand: number, g: many(10_000, { $value: '{brand}' }) }, { brand: weight }],
  ])('leaves room for ten thousand tokens that %s', (_, ours, theirs) => {
    expect(endOf(JSON.stringify(ours), JSON.stringify(theirs))).toBe('planned');
  });

  const inItself = { $extends: `{g.${'x'.repeat(900)}}`, ...many(2000, { $value: '{x}' }) };
  const typed = { g: { $type: 'number', hand: { $value: 1 } } };
  const linked = { base: { $type: 'number' }, g: { $extends: '{base}', ...many(20_000, { $value: 1 }) } };
  const stops = { $type: 'gradient', $value: Array.from({ length: 5000 }, () => '{none}') };

  it.each<[string, unknown, unknown]>([
    ['a group that extends one inside itself', { x: number, g: inItself }, { x: weight }],
    ['thousands of tokens below hundreds of groups', typed, { g: nested(480, many(2000, { $value: 1 })) }],
    ['a large group that extends another', linked, { base: weight }],
    [
      'a long value that many tokens refer to',
      { stops, g: many(5000, { $value: '{stops}' }) },
      { stops: weight },
    ],
  ])('is bounded for %s', (_, ours, theirs) => {
    endOf(JSON.stringify(ours), JSON.stringify(theirs));
  });

  it('is bounded for an indentation of thousands of spaces, which each line of an export would get', () => {
    const ours = `{\n${' '.repeat(100_000)}"a": {"$type": "number", "$value": 1}\n}`;
    endOf(ours, JSON.stringify(many(20_000, number), null, 1));
  });
});
