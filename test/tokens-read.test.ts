import { describe, expect, it } from 'vitest';
import { readTokens, type TokenFile } from '../src/core/tokens/read.js';

const RED = { colorSpace: 'srgb', components: [1, 0, 0] };
const PX = { value: 1, unit: 'px' };
const MS = { value: 1, unit: 'ms' };

function fileOf(tokens: unknown): TokenFile {
  const file = readTokens(typeof tokens === 'string' ? tokens : JSON.stringify(tokens, null, 2));
  if (!file.ok) throw new Error(`expected a file that can be read: ${file.problem}`);
  return file;
}

/** The value of each token that passes, by path. */
const valuesOf = (tokens: unknown): Record<string, unknown> =>
  Object.fromEntries(fileOf(tokens).tokens.map(({ path, value }) => [path, value]));

/** Each problem as `path: problem`, in order. */
const problemsOf = (tokens: unknown): string[] =>
  fileOf(tokens).problems.map(({ path, problem }) => `${path}: ${problem}`);

const isValid = (type: string, value: unknown): boolean => {
  const { tokens, problems } = fileOf({ one: { $type: type, $value: value } });
  expect(tokens.length + problems.length).toBe(1);
  return tokens.length === 1;
};

describe('the values of each type', () => {
  const shadow = { color: RED, offsetX: PX, offsetY: PX, blur: PX, spread: PX };
  const stop = { color: RED, position: 0.5 };
  const text = { fontFamily: 'Inter', fontSize: PX, fontWeight: 400, letterSpacing: PX, lineHeight: 1.5 };
  const dashes = { dashArray: [PX, PX], lineCap: 'round' };

  it.each<[string, unknown]>([
    ['color', { ...RED, alpha: 0.5, hex: '#FF0000' }],
    ['color', { colorSpace: 'hsl', components: ['none', 0, 100] }],
    ['color', { colorSpace: 'hwb', components: [359.9, 0, 100] }],
    ['color', { colorSpace: 'lab', components: [50, -160, 160] }],
    ['color', { colorSpace: 'lch', components: [50, 230, 10] }],
    ['color', { colorSpace: 'oklab', components: [0.5, -0.5, 0.5] }],
    ['color', { colorSpace: 'oklch', components: [0.5, 0.4, 10] }],
    ['color', { colorSpace: 'xyz-d50', components: [0.5, 0.4, 1] }],
    ['dimension', { value: -0.5, unit: 'rem' }],
    ['fontFamily', 'Inter'],
    ['fontFamily', ['Inter', 'sans-serif']],
    ['fontWeight', 1000],
    ['fontWeight', 'semi-bold'],
    ['duration', { value: 1.5, unit: 's' }],
    ['cubicBezier', [0, -2, 1, 2]],
    ['number', -2.5],
    ['strokeStyle', 'dashed'],
    ['strokeStyle', dashes],
    ['border', { color: RED, width: PX, style: dashes }],
    ['transition', { duration: MS, delay: MS, timingFunction: [0, 0, 1, 1] }],
    ['shadow', { ...shadow, inset: true }],
    ['shadow', [shadow, shadow]],
    ['gradient', [stop, stop]],
    ['typography', text],
  ])('takes a %s such as %j', (type, value) => {
    expect(valuesOf({ one: { $type: type, $value: value } })).toEqual({ one: value });
  });

  it.each<[string, unknown]>([
    ['color', '#ff0000'],
    ['color', { colorSpace: 'cmyk', components: [0, 0, 0] }],
    ['color', { colorSpace: 'srgb', components: [255, 0, 0] }],
    ['color', { colorSpace: 'srgb', components: [0, 0] }],
    ['color', { colorSpace: 'hsl', components: [360, 0, 0] }],
    ['color', { colorSpace: 'oklch', components: [0.5, -1, 0] }],
    ['color', { components: [0, 0, 0] }],
    ['color', { ...RED, alpha: 2 }],
    ['color', { ...RED, hex: '#f00' }],
    ['color', { ...RED, name: 'red' }],
    ['dimension', 16],
    ['dimension', '16px'],
    ['dimension', { value: 16, unit: 'em' }],
    ['dimension', { value: '16', unit: 'px' }],
    ['fontFamily', 5],
    ['fontFamily', ['Inter', 5]],
    ['fontWeight', 0],
    ['fontWeight', 'Bold'],
    ['duration', { value: 1, unit: 'px' }],
    ['cubicBezier', [2, 0, 1, 1]],
    ['cubicBezier', [0, 0, 1]],
    ['number', '1'],
    ['strokeStyle', 'wavy'],
    ['strokeStyle', { ...dashes, lineCap: 'flat' }],
    ['border', { color: RED, width: PX }],
    ['transition', { duration: MS, delay: MS, timingFunction: 'ease' }],
    ['shadow', { ...shadow, inset: 'yes' }],
    ['shadow', [[shadow]]],
    ['gradient', stop],
    ['gradient', [[stop]]],
    ['typography', { ...text, lineHeight: PX }],
    ['Color', RED],
  ])('does not take a %s such as %j', (type, value) => {
    expect(isValid(type, value)).toBe(false);
  });

  it('refuses a number past what a number can hold', () => {
    expect(problemsOf('{"one": {"$type": "number", "$value": 1e999}}')).toEqual([
      'one: needs a number in $value',
    ]);
  });

  it('reads a position outside the axis of a gradient as its end', () => {
    const stops = [42, -99].map((position) => ({ ...stop, position }));
    expect(valuesOf({ one: { $type: 'gradient', $value: stops } })).toMatchObject({
      one: [{ position: 1 }, { position: 0 }],
    });
  });
});

describe('groups and types', () => {
  it('gives each token its path, type, value and line', () => {
    expect(fileOf({ space: { $type: 'dimension', small: { $value: PX } } }).tokens).toEqual([
      { path: 'space.small', line: 4, type: 'dimension', value: PX },
    ]);
  });

  it('takes the type of the nearest group, and the own type before it', () => {
    const tokens = {
      $type: 'color',
      near: { $type: 'number', deep: { one: { $value: 1 } }, own: { $type: 'dimension', $value: PX } },
      far: { $root: { $value: RED } },
    };
    expect(fileOf(tokens).tokens.map(({ path, type }) => `${path} ${type}`)).toEqual([
      'near.deep.one number',
      'near.own dimension',
      'far.$root color',
    ]);
  });

  it('never guesses a type', () => {
    expect(problemsOf({ one: { $value: RED } })).toEqual([
      'one: has no $type, and neither has a group it is in or a token it refers to',
    ]);
  });

  it('warns of a type the format does not have, and passes no such token', () => {
    const { tokens, problems } = fileOf({ one: { $type: 'string', $value: 'hello' } });
    expect(tokens).toEqual([]);
    expect(problems).toMatchObject([{ path: 'one', severity: 'warning', line: 2 }]);
  });

  it('warns of a property the format does not have, and passes its token', () => {
    const { tokens, problems } = fileOf({ one: { $type: 'number', $value: 1, $mode: 'dark' } });
    expect(tokens).toHaveLength(1);
    expect(problems).toMatchObject([{ severity: 'warning', line: 5 }]);
  });

  it.each<[string, unknown]>([
    ['needs a string in $description', { one: { $type: 'number', $value: 1, $description: 1 } }],
    ['needs true, false or a string in $deprecated', { one: { $type: 'number', $value: 1, $deprecated: 0 } }],
    ['needs an object in $extensions', { one: { $type: 'number', $value: 1, $extensions: [] } }],
    ['has a value and holds dark', { one: { $type: 'number', $value: 1, dark: { $value: 2 } } }],
    ['is neither a token nor a group', { one: '#ff0000' }],
    ['has a name with a dot or a brace', { 'a.b': { $type: 'number', $value: 1 } }],
    ['is a $root without a $value', { one: { $root: {} } }],
    ['holds both $value and $ref', { one: { $type: 'number', $value: 1, $ref: '#/two' } }],
  ])('reports what %s', (problem, tokens) => {
    const { tokens: passed, problems } = fileOf(tokens);
    expect(passed).toEqual([]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({
      severity: 'error',
      problem: expect.stringContaining(problem) as string,
    });
  });

  it('allows an empty group, and warns of one that has a type and nothing else', () => {
    expect(problemsOf({ later: { $description: 'soon' } })).toEqual([]);
    expect(fileOf({ one: { $type: 'color' } }).problems).toMatchObject([{ severity: 'warning' }]);
  });
});

describe('groups that extend a group', () => {
  const base = { $type: 'number', a: { $value: 1 }, deep: { b: { $value: 2 }, c: { $value: 3 } } };

  it.each([
    ['$extends', '{base}'],
    ['$extends', '#/base'],
    ['$ref', '#/base'],
  ])('inherits tokens and the type through %s %s, and its own win', (key, reference) => {
    const tokens = { base, more: { [key]: reference, deep: { b: { $value: 20 } }, d: { $value: 4 } } };
    expect(problemsOf(tokens)).toEqual([]);
    expect(valuesOf(tokens)).toEqual({
      ...{ 'base.a': 1, 'base.deep.b': 2, 'base.deep.c': 3 },
      ...{ 'more.a': 1, 'more.deep.b': 20, 'more.deep.c': 3, 'more.d': 4 },
    });
  });

  it('replaces an inherited token whole, and refers to inherited ones', () => {
    const tokens = {
      base,
      more: { $extends: '{base}', a: { $type: 'dimension', $value: PX }, e: { $value: '{more.deep.c}' } },
      last: { $extends: '{more.deep}' },
    };
    expect(problemsOf(tokens)).toEqual([
      'last.b: has no $type, and neither has a group it is in or a token it refers to',
      'last.c: has no $type, and neither has a group it is in or a token it refers to',
    ]);
    expect(valuesOf(tokens)).toMatchObject({ 'more.a': PX, 'more.e': 3 });
  });

  it('lets a group and a group in it extend the same one', () => {
    const tokens = { base, a: { $extends: '{base}', in: { $extends: '{base}' } } };
    expect(problemsOf(tokens)).toEqual([]);
    expect(valuesOf(tokens)).toMatchObject({ 'a.in.deep.b': 2 });
  });

  it('reports every group in a circle, and one that extends a group around it', () => {
    const circle = { a: { $extends: '{b}' }, b: { $extends: '{c}' }, c: { $extends: '{a}' } };
    expect(fileOf(circle).problems.map(({ path }) => path)).toEqual(['a', 'b', 'c']);
    const inside = { base: { ...base, in: { $extends: '{base}' } } };
    expect(problemsOf(inside)).toEqual(['base.in: extends a group that it is in itself']);
  });

  it.each([['{gone}'], ['{base.a}'], ['base'], ['other.json#/base'], ['#/base/a/$value']])(
    'reports a group that extends %s, and keeps its own tokens',
    (reference) => {
      const { tokens, problems } = fileOf({
        base,
        one: { $extends: reference, $type: 'number', x: { $value: 9 } },
      });
      expect(problems.map(({ path, severity }) => `${path} ${severity}`)).toEqual(['one error']);
      expect(tokens.map(({ path }) => path)).toContain('one.x');
    },
  );
});

describe('references', () => {
  const blue = { $type: 'color', $value: { ...RED, components: [0.2, 0.4, 0.9] } };

  it('follows a chain and gives an alias the type it leads to', () => {
    const tokens = {
      blue,
      n: { $type: 'number', brand: { $value: '{blue}' }, link: { $value: '{n.brand}' } },
      whole: { $ref: '#/blue' },
      value: { $ref: '#/blue/$value', $type: 'color' },
      hue: { $ref: '#/blue/$value/components/0', $type: 'number' },
    };
    expect(problemsOf(tokens)).toEqual([]);
    expect(valuesOf(tokens)).toEqual({
      ...{ blue: blue.$value, 'n.brand': blue.$value, 'n.link': blue.$value },
      ...{ whole: blue.$value, value: blue.$value, hue: 0.2 },
    });
  });

  it('reads parts of a value by pointer, escaped names too', () => {
    const tokens = {
      'a/b~c': blue,
      size: { $type: 'dimension', $value: PX },
      mixed: {
        $type: 'color',
        $value: { colorSpace: 'srgb', components: [{ $ref: '#/a~1b~0c/$value/components/1' }, 0, 1] },
      },
      wide: { $type: 'dimension', $value: { value: 3, unit: { $ref: '#/size/$value/unit' } } },
    };
    expect(problemsOf(tokens)).toEqual([]);
    expect(valuesOf(tokens)).toMatchObject({
      mixed: { components: [0.4, 0, 1] },
      wide: { value: 3, unit: 'px' },
    });
  });

  it('reads references inside composite values', () => {
    const tokens = {
      blue,
      px: { $type: 'dimension', $value: PX },
      end: { $type: 'number', $value: 1 },
      start: { $type: 'gradient', $value: [{ color: '{blue}', position: 0 }] },
      line: { $type: 'border', $value: { color: '{blue}', width: '{px}', style: 'solid' } },
      fade: { $type: 'gradient', $value: ['{start}', { color: '{blue}', position: '{end}' }] },
    };
    expect(problemsOf(tokens)).toEqual([]);
    expect(valuesOf(tokens)).toMatchObject({
      line: { color: blue.$value, width: PX },
      fade: [[{ position: 0 }], { position: 1 }],
    });
  });

  it.each<[string, unknown]>([
    ['refers to "{gone}", which is no token of this file', '{gone}'],
    ['refers to "{group}", which is no token of this file', '{group}'],
    ['refers to "#/gone", which is no token of this file', { $ref: '#/gone' }],
    ['refers to "{size}", whose type is dimension and not color', '{size}'],
    ['refers to "{broken}", which is not understood or does not fit there', '{broken}'],
    [
      'refers to "#/size/$value/unit", which is not understood or does not fit there',
      { $ref: '#/size/$value/unit' },
    ],
    ['has no reference that can be read in this file: "{blue"', '{blue'],
    [
      'has no reference that can be read in this file: "https://example.com/t.json#/a"',
      { $ref: 'https://example.com/t.json#/a' },
    ],
    ['refers to "{end}" where only a value or a $ref can stand', { ...RED, alpha: '{end}' }],
    ['holds value beside a $ref', { $ref: '#/blue', value: 3 }],
  ])('reports a colour that %s', (problem, value) => {
    const tokens = {
      blue,
      group: { $description: 'none' },
      size: { $type: 'dimension', $value: PX },
      end: { $type: 'number', $value: 1 },
      broken: { $type: 'color', $value: 'red' },
      one: { $type: 'color', $value: value },
    };
    expect(problemsOf(tokens).filter((text) => text.startsWith('one: '))).toEqual([`one: ${problem}`]);
  });

  it.each([[{}], [{ $type: 'color' }]])(
    'reports every token in a circle, and one that leads to it',
    (own) => {
      const tokens = {
        a: { ...own, $value: '{b}' },
        b: { ...own, $value: '{a}' },
        self: { ...own, $value: '{self}' },
        into: { ...own, $value: '{a}' },
        ref: { ...own, $ref: '#/ref2' },
        ref2: { ...own, $ref: '#/ref' },
      };
      const { tokens: passed, problems } = fileOf(tokens);
      expect(passed).toEqual([]);
      expect(problems.map(({ path }) => path)).toEqual(['a', 'b', 'self', 'into', 'ref', 'ref2']);
    },
  );
});
