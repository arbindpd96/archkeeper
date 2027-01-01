import { describe, expect, it } from 'vitest';
import { type DesignToken, readTokens } from '../src/core/tokens/read.js';
import { isRecord } from '../src/core/text.js';
import { cssOf, tokensByValue } from '../src/hooks/runtime/design/tokens.js';
import { writtenValues } from '../src/hooks/runtime/design/written.js';

const BLUE = { colorSpace: 'srgb', components: [0.231, 0.51, 0.965], alpha: 1, hex: '#3b82f6' };
const px = (value: number): object => ({ value, unit: 'px' });

const DESIGN = {
  $description: 'A small design system.',
  color: {
    $type: 'color',
    blue: { $value: BLUE, $description: 'Links.' },
    violet: { $value: { colorSpace: 'hsl', components: [262, 83, 58], alpha: 0.5 } },
    brand: { $root: { $value: '{color.blue}' }, soft: { $value: '{color.brand.$root}', $type: 'color' } },
  },
  space: {
    $type: 'dimension',
    small: { $value: px(8) },
    large: { $value: px(24), $extensions: { 'a.b': 1 } },
  },
  time: { fast: { $type: 'duration', $value: { value: 0.15, unit: 's' } } },
  font: { $type: 'fontFamily', body: { $value: ['Inter', 'sans-serif'] }, code: { $value: 'Fira Code' } },
};

/** Each name the hook's reader takes, with the key of its value. */
const taken = (text: string): [string, string][] =>
  [...tokensByValue(text)]
    .flatMap(([key, names]) => names.map((name): [string, string] => [name, key]))
    .sort();

const tokensOf = (text: string): readonly DesignToken[] => {
  const file = readTokens(text);
  return file.ok ? file.tokens : [];
};

/** The same from the full reader, without the names that get no hint. */
const understood = (text: string): [string, string][] =>
  tokensOf(text)
    .flatMap(({ path, type, value }): [string, string][] => {
      const [written] = writtenValues(cssOf([type, value]));
      return written === undefined || !/^[\w.-]+$/.test(path) ? [] : [[path, written.key]];
    })
    .sort();

const isSubset = (text: string): boolean => {
  const full = new Map(understood(text));
  return taken(text).every(([name, key]) => full.get(name) === key);
};

const ODD_VALUES = [
  ...[
    null,
    true,
    -1,
    0.5,
    360,
    1000,
    '',
    'px',
    'color',
    'dimension',
    'none',
    '#fff',
    '{color.blue}',
    '{space}',
  ],
  ...['{space.small}', '{', [], ['#3b82f6'], [1, 0, 0], {}, px(8), { $ref: '#/color/blue/$value' }, BLUE],
  { $value: px(4) },
];
const ODD_KEYS = [
  '$ref',
  '$extends',
  '$root',
  '$type',
  '$value',
  '$new',
  'a.b',
  '{a}',
  '',
  '__proto__',
  'plain',
];

/** The value with every single value in it replaced by each odd one, and every key renamed or joined by an odd one. */
function* mutations(value: unknown): Generator {
  yield* ODD_VALUES;
  if (Array.isArray(value)) {
    for (const [at, item] of value.entries()) for (const next of mutations(item)) yield value.with(at, next);
  } else if (isRecord(value)) {
    const entries = Object.entries(value);
    for (const [at, [name, item]] of entries.entries()) {
      for (const next of mutations(item)) yield Object.fromEntries(entries.with(at, [name, next]));
      for (const key of ODD_KEYS) yield Object.fromEntries(entries.with(at, [key, item]));
    }
    for (const key of ODD_KEYS) {
      for (const odd of ODD_VALUES) yield Object.fromEntries([...entries, [key, odd]]);
    }
  }
}

describe("the hook's own reader of the token file (v0.3 M4)", () => {
  it('takes every colour, dimension, duration and font the full reader understands, in their order', () => {
    const text = JSON.stringify(DESIGN);
    expect(taken(text)).toEqual(understood(text));
    expect(taken(text)).toHaveLength(8);
    expect(tokensByValue(text).get('rgb 59 130 246 255')).toEqual(['color.blue', 'color.brand.soft']);
  });

  it('leaves out a deprecated token, and a colour in a space it does not compare', () => {
    const more = {
      ...DESIGN,
      old: { $type: 'dimension', $value: px(5), $deprecated: 'Use space.small.' },
      oklch: { $type: 'color', $value: { colorSpace: 'oklch', components: [0.6, 0.25, 292] } },
    };
    expect(understood(JSON.stringify(more))).toHaveLength(9);
    expect(taken(JSON.stringify(more))).toEqual(taken(JSON.stringify(DESIGN)));
  });

  it('takes no token the full reader refuses, whatever one place of the file holds', () => {
    let count = 0;
    const wrong: string[] = [];
    for (const design of mutations(DESIGN)) {
      const text = JSON.stringify(design);
      count += 1;
      if (!isSubset(text)) wrong.push(text);
    }
    expect(wrong).toEqual([]);
    expect(count).toBeGreaterThan(5_000);
  });

  it.each([
    ['a key given twice', '{"a":{"$type":"dimension","$value":{"value":8,"value":9,"unit":"px"}}}'],
    [
      'a key given twice, once escaped',
      '{"a":{"$type":"dimension","\\u0024type":"dimension","$value":{"value":8,"unit":"px"}}}',
    ],
    ['a list at the top', '[{"$value":1}]'],
    [
      'a name past the limit',
      JSON.stringify({ ...DESIGN, ['n"'.repeat(501)]: { $type: 'dimension', $value: px(5) } }),
    ],
    [
      'a reference past the limit',
      JSON.stringify({ ...DESIGN, a: { $type: 'dimension', $value: `{${'n'.repeat(1_000)}}` } }),
    ],
    ['nesting past the limit', `${'{"a":'.repeat(600)}{}${'}'.repeat(600)}`],
  ])('takes nothing from a file with %s', (_, text) => {
    expect(taken(text)).toEqual([]);
    expect(understood(text)).toEqual([]);
  });

  it('counts no key inside a text, so quotes and colons in a description change nothing', () => {
    const described = { ...DESIGN, $description: 'He said "a": "b", \\" and {"c": 1}' };
    expect(taken(JSON.stringify(described))).toHaveLength(8);
  });

  it('leaves out what a group inherits and circles of references', () => {
    const more = {
      ...DESIGN,
      child: { $extends: '{space}', own: { $type: 'dimension', $value: px(5) } },
      loop: { $type: 'color', a: { $value: '{loop.b}' }, b: { $value: '{loop.a}' } },
    };
    expect(taken(JSON.stringify(more))).toEqual(taken(JSON.stringify(DESIGN)));
  });
});
