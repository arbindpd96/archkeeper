import { describe, expect, it } from 'vitest';
import { readTokens, type TokenFile, understoodTokens } from '../src/core/tokens/read.js';
import { timesReference } from './time-limit.js';

/** Strict on Linux, where CI runs every test, and twice as much elsewhere, since the ratio differs between systems. */
const MOST_TIMES_REFERENCE = process.platform === 'linux' ? 40 : 80;

const reasonOf = (text: string): string => {
  const file = readTokens(text);
  return file.ok ? 'read' : file.reason;
};

function fileOf(text: string): TokenFile {
  const file = readTokens(text);
  if (!file.ok) throw new Error(`expected a file that can be read: ${file.problem}`);
  return file;
}

/** A file with one member for each number below `count`, and a last one. */
function numbered(count: number, member: (index: number) => unknown, last: unknown): string {
  const members = Array.from({ length: count }, (_, index) => [`t${String(index)}`, member(index)] as const);
  return JSON.stringify({ ...Object.fromEntries(members), [`t${String(count)}`]: last });
}

describe('a hostile token file', () => {
  it('leaves room for a design system of ten thousand tokens', () => {
    const color = { $type: 'color', $value: { colorSpace: 'srgb', components: [0.1, 0.2, 0.3], alpha: 1 } };
    const text = numbered(
      10_000,
      (index) => (index % 2 === 0 ? color : { $value: `{t${String(index - 1)}}` }),
      {},
    );
    expect(fileOf(text).tokens).toHaveLength(10_000);
  });

  it('is refused when it is too large, too deep, not JSON or has two readings', () => {
    expect(reasonOf(' '.repeat(4_000_001))).toBe('too-much');
    expect(reasonOf('{"a":'.repeat(600) + '{}' + '}'.repeat(600))).toBe('too-deep');
    expect(reasonOf('{"a": 1,}')).toBe('not-json');
    expect(reasonOf('[]')).toBe('not-an-object');
    expect(reasonOf('{"a": {}, "a": {}}')).toBe('two-readers');
    expect(understoodTokens('nothing')).toEqual([]);
  });

  it('is refused when a few groups stand for millions of tokens', () => {
    const text = numbered(
      40,
      (index) => {
        const next = { $extends: `{t${String(index + 1)}}` };
        return { left: next, right: next };
      },
      { $type: 'number', x: { $value: 1 } },
    );
    expect(reasonOf(text)).toBe('too-much');
  });

  /** Groups that each hold the next one twice, so that the last one stands there 2^count times. */
  const doubled = (count: number, last: unknown): string =>
    numbered(
      count,
      (index) => {
        const next = { $extends: `{t${String(index + 1)}}` };
        return { left: next, right: next };
      },
      last,
    );
  const long = (length: number): string => 'x'.repeat(length);

  it.each<[string, unknown]>([
    ['reference', { x: { $value: `{${long(10_000)}}` } }],
    ['pointer', { x: { $ref: `#/${long(10_000)}` } }],
    ['name', { [long(10_000)]: { $type: 'number', $value: 1 } }],
    ['type', { x: { $type: long(10_000), $value: 1 } }],
  ])('is refused for a %s past the limit, however often it stands there', (_, last) => {
    const file = readTokens(doubled(12, last));
    expect(file).toMatchObject({ ok: false, problem: expect.stringContaining('1,000 characters') as string });
  });

  it.each<[string, unknown]>([
    ['paths', { [long(1000)]: { [long(999)]: { $type: 'number', $value: 1 } } }],
    ['references', { x: { $value: `{${long(990)}}` } }],
    ['texts', { x: { $type: 'fontFamily', $value: long(300_000) } }],
    ['lists', { x: { $type: 'fontFamily', $value: Array.from({ length: 10_000 }, () => 'x') } }],
    [
      'properties',
      {
        x: { $value: 1, ...Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`$${String(i)}`, 1])) },
      },
    ],
  ])('is refused in time when its %s are long and stand there thousands of times', (_, last) => {
    const text = doubled(14, last);
    const times = timesReference(() => {
      expect(reasonOf(text)).toBe('too-much');
    });
    const meaning = 'times the fixed work of test/time-limit.ts; past the limit, the reader got slower';
    expect(times, meaning).toBeLessThan(MOST_TIMES_REFERENCE);
  });

  it('is refused when a few values stand for millions of others', () => {
    const text = numbered(
      40,
      (index) => {
        const next = `{t${String(index + 1)}}`;
        return { $type: 'gradient', $value: [next, next] };
      },
      { $type: 'gradient', $value: [] },
    );
    expect(reasonOf(text)).toBe('too-much');
  });

  it.each([['$value'], ['$extends'], ['$ref']])(
    'reports a chain of thousands through %s, and reads its last hundred',
    (key) => {
      const text = numbered(
        2000,
        (index) => {
          const next = `t${String(index + 1)}`;
          return { [key]: key === '$ref' ? `#/${next}` : `{${next}}` };
        },
        key === '$extends' ? { $type: 'number', x: { $value: 1 } } : { $type: 'number', $value: 1 },
      );
      const { tokens, problems } = fileOf(text);
      expect(problems.length).toBeGreaterThan(1800);
      expect(tokens.length).toBeGreaterThan(40);
      expect(tokens.length).toBeLessThan(200);
    },
  );

  it('keeps __proto__ and constructor as plain names', () => {
    const text = `{"$type": "number", "__proto__": {"$value": 1}, "constructor": {"toString": {"$value": "{__proto__}"}},
      "x": {"$type": "dimension", "$value": {"value": 1, "unit": "px", "__proto__": 1}}}`;
    const { tokens, problems } = fileOf(text);
    expect(tokens.map(({ path, value }) => [path, value])).toEqual([
      ['__proto__', 1],
      ['constructor.toString', 1],
    ]);
    expect(problems).toMatchObject([{ path: 'x', problem: expect.stringContaining('__proto__') as string }]);
    expect(({} as Record<string, unknown>).$value).toBeUndefined();
  });

  it('is told of with control characters escaped and long text cut', () => {
    const name = `\u001b[2J\u202e\n${'x'.repeat(900)}`;
    const text = JSON.stringify({
      [name]: { $type: 'color', $value: `{${name}}` },
      b: { $type: name, $value: 1 },
    });
    const { problems } = fileOf(text);
    expect(problems).toHaveLength(2);
    for (const { path, problem } of problems) {
      expect(path + problem).not.toMatch(/[\p{Cc}\p{Cf}]/u);
      expect((path + problem).length).toBeLessThan(1200);
    }
  });
});
