import { describe, expect, it } from 'vitest';
import { planImport } from '../src/core/tokens/import.js';
import { processorTime, timeLimit } from './time-limit.js';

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
  const start = processorTime();
  const plan = planImport(ours, theirs);
  expect(processorTime() - start).toBeLessThan(timeLimit(5_000));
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

  const wide = `{\n${' '.repeat(199)}"a": {"$type": "number", "$value": 1}\n}`;
  const blank = (count: number): string => `{"$type": "number",${'\n'.repeat(count)}"$value": 1}`;

  it.each([
    ['one token', `{"b": ${blank(3_900_000)}}`],
    [
      'many tokens',
      `{${Array.from({ length: 300 }, (_, at) => `"b${String(at)}": ${blank(12_000)}`).join()}}`,
    ],
  ])('refuses blank lines in %s that would each get an indentation', (_, theirs) => {
    expect(endOf(wide, theirs)).toBe('too-much');
  });

  it('refuses blank lines that a person has beside a value, in an export with a long indentation', () => {
    const extensions = Array.from({ length: 300 }, (_, at) => `"e${String(at)}": [${'\n'.repeat(12_000)}]`);
    const ours = `{"a": {"$type": "number", "$value": 1, "$extensions": {${extensions.join()}}}}`;
    const theirs = `{"a": {"$type": "number", "$value": 2, "$extensions": {\n${' '.repeat(199)}"x": 1}}}`;
    expect(endOf(ours, theirs)).toBe('too-much');
  });

  it('is bounded for thousands of tokens of an unknown type that follow each other', () => {
    const acme = (value: unknown): object => ({ $type: 'acme', $value: value });
    const chain = Array.from({ length: 5000 }, (_, at): object => ({
      [`c${String(at)}`]: acme(`{c${String(at + 1)}}`),
    }));
    const long = acme('x'.repeat(100_000));
    const ours = { ...many(5000, acme('{long}')), long };
    endOf(JSON.stringify(Object.assign({}, ...chain)), JSON.stringify({ c4999: acme(1) }));
    endOf(JSON.stringify(ours), JSON.stringify({ long: acme(2) }));
  });

  it('does not blame the export when only the token file would be too large', () => {
    const large = (name: string): string =>
      JSON.stringify({ [name]: { ...number, $description: 'x'.repeat(2.8e6) } });
    expect(planImport(large('a'), large('b'))).toMatchObject({
      reason: 'too-much',
      problem: 'the token file would be larger than 4 MB after the import.',
    });
  });
});
