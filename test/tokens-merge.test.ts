import { describe, expect, it } from 'vitest';
import { type ImportPlan, planImport } from '../src/core/tokens/import.js';
import { readTokens } from '../src/core/tokens/read.js';

function planOf(ours: string | undefined, theirs: string): ImportPlan {
  const plan = planImport(ours, theirs);
  if (!plan.ok) throw new Error(`expected a plan: ${plan.problem}`);
  return plan;
}

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
const number = (value: number): object => ({ $type: 'number', $value: value });

/** Type and value of each token that passes, by path. */
function meaning(text: string): Record<string, unknown> {
  const file = readTokens(text);
  if (!file.ok) throw new Error(file.problem);
  return Object.fromEntries(file.tokens.map(({ path, type, value }) => [path, [type, value]]));
}

describe('an import into a token file', () => {
  it('takes the export as it is written when there is no file yet, or an empty one', () => {
    const theirs = '{ "a": { "$type": "number", "$value": 1.50 } }';
    expect(planOf(undefined, theirs)).toMatchObject({ text: `${theirs}\n`, added: [['a']] });
    expect(planOf('{}', `\uFEFF${theirs}\r\n`).text).toBe(`${theirs}\n`);
  });

  it('adds, changes and keeps by path, and leaves every other byte alone', () => {
    const ours = `{
  "size": {
    "$description": "ours",
    "small": { "$type": "number", "$value": 1.0 },
    "own": { "$type": "number",   "$value": 7 }
  }
}
`;
    const theirs = json({ size: { small: number(2), big: number(3) }, line: { thin: number(4) } });
    const plan = planOf(ours, theirs);
    expect(plan).toMatchObject({
      ...{
        added: [
          ['size', 'big'],
          ['line', 'thin'],
        ],
        changed: [['size', 'small']],
      },
      ...{ kept: [['size', 'own']], clashes: [], unfit: [] },
    });
    expect(plan.text).toBe(`{
  "size": {
    "$description": "ours",
    "small": {
      "$type": "number",
      "$value": 2
    },
    "own": { "$type": "number",   "$value": 7 },
    "big": {
      "$type": "number",
      "$value": 3
    }
  },
  "line": {
    "thin": {
      "$type": "number",
      "$value": 4
    }
  }
}
`);
  });

  it('changes nothing the second time, nor for another order or spacing', () => {
    const ours = json({ a: { $type: 'number', b: { $value: 1 } }, hand: number(5) });
    const theirs = json({ a: { $type: 'dimension', b: { $value: { unit: 'px', value: 2 } } }, c: number(1) });
    const { text } = planOf(ours, theirs);
    expect(planOf(text, theirs)).toMatchObject({
      text,
      added: [],
      changed: [],
      kept: [['hand'], ['a', '$type']],
    });
    const turned = '{"hand": {"$value": 5, "$type": "number"}}';
    expect(planOf(ours, turned)).toMatchObject({ text: ours, changed: [] });
  });

  it('gives a token the type of its group in the export, and leaves the types of others', () => {
    const ours = json({ a: { $type: 'number', hand: { $value: 1 } }, b: { hand: number(1) } });
    const theirs = json({
      a: {
        $type: 'fontFamily',
        new: { $value: 'Inter' },
        same: { $value: '{a.new}' },
        in: { x: { $value: 'A' } },
      },
      b: { $type: 'number', new: { $value: 2 } },
    });
    const { text } = planOf(ours, theirs);
    expect(meaning(text)).toEqual({
      ...{ 'a.hand': ['number', 1], 'b.hand': ['number', 1], 'b.new': ['number', 2] },
      ...{
        'a.new': ['fontFamily', 'Inter'],
        'a.same': ['fontFamily', 'Inter'],
        'a.in.x': ['fontFamily', 'A'],
      },
    });
  });

  it('changes the last member of a group and adds one after it', () => {
    const plan = planOf(
      json({ g: { a: number(1) } }),
      json({ g: { a: number(2), b: number(3) }, c: number(4) }),
    );
    expect(plan.text).toBe(json({ g: { a: number(2), b: number(3) }, c: number(4) }));
  });

  it('never removes a token for a group, or a group for a token', () => {
    const ours = json({ a: number(1), b: { c: number(2) } });
    const plan = planOf(ours, json({ a: { x: number(3) }, b: number(4) }));
    expect(plan).toMatchObject({ text: ours, clashes: [['a'], ['b']], added: [], changed: [] });
  });

  it('keeps what it does not understand exactly', () => {
    const theirs = `{
  "a": { "$type": "string", "$value": "x", "$extensions": { "com.figma.scopes": [ "ALL" ],  "n": 1e2 } },
  "b": { "$type": "dimension", "$value": "16px" },
  "c": 12345678901234567890
}
`;
    expect(planOf(undefined, theirs).text).toBe(theirs);
    const { text } = planOf(json({ hand: number(1) }), theirs);
    expect(text).toContain('"$extensions": { "com.figma.scopes": [ "ALL" ],  "n": 1e2 }');
    expect(text).toContain('12345678901234567890');
  });

  it('keeps the line ends of the file', () => {
    const ours = json({ a: number(1) }).replaceAll('\n', '\r\n');
    const { text } = planOf(ours, json({ b: number(2) }));
    expect(text.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/);
  });

  it('takes hostile names as names, on one long line too', () => {
    const theirs = `{"__proto__":{"$type":"number","$value":1},"x\\u202e\\n":{"constructor":{"$type":"number","$value":2}}}`;
    const plan = planOf('{"a":{"$type":"number","$value":0}}', theirs);
    expect(plan.added).toEqual([['__proto__'], ['x\u202e\n', 'constructor']]);
    expect(Object.keys(meaning(plan.text))).toEqual(['a', '__proto__', 'x\u202e\n.constructor']);
    expect(plan.text).toContain(String.raw`"x\u202e\n"`);
  });

  it('refuses a file it cannot read exactly, and says which', () => {
    expect(planImport('{}', '{"a":{},"a":{}}')).toMatchObject({ ok: false, side: 'theirs' });
    expect(planImport('{"a": 1,}', '{}')).toMatchObject({ ok: false, side: 'ours' });
  });

  it('reads thousands of tokens on one line in time', () => {
    const tokens = Object.fromEntries(
      Array.from({ length: 5000 }, (_, index) => [`t${String(index)}`, number(index)]),
    );
    const plan = planOf(json({ hand: number(1) }), JSON.stringify(tokens));
    expect(plan.added).toHaveLength(5000);
  });
});

/** Plans an import, checks that a second one changes nothing more, and gives the plan. */
function settled(ours: unknown, theirs: unknown): ImportPlan {
  const plan = planOf(json(ours), json(theirs));
  expect(planOf(plan.text, json(theirs))).toMatchObject({ text: plan.text, added: [], changed: [] });
  return plan;
}

describe('an import never gives a token another type or value', () => {
  const weights = { $type: 'fontWeight', hand: { $value: 1 } };

  it('when it refers to a part of a value by $ref', () => {
    const plan = settled(
      { n: weights },
      {
        size: { $type: 'dimension', $value: { value: 400, unit: 'px' } },
        n: {
          $type: 'number',
          part: { $ref: '#/size/$value/value' },
          inside: { $value: { $ref: '#/n/part/$value' } },
        },
      },
    );
    expect(plan.unfit).toEqual([]);
    expect(meaning(plan.text)).toMatchObject({ 'n.part': ['number', 400], 'n.hand': ['fontWeight', 1] });
  });

  it('when a group in its group extends another', () => {
    const theirs = {
      base: { $type: 'number', a: { $value: 400 } },
      g: { $type: 'fontWeight', sub: { $extends: '{base}', c: { $value: 5 } } },
    };
    const plan = settled({ g: { hand: number(1) } }, theirs);
    expect(plan.unfit).toEqual([]);
    expect(meaning(plan.text)).toEqual({ ...meaning(json(theirs)), 'g.hand': ['number', 1] });
  });

  it('when the export has its group extend another one, and a person wrote the token', () => {
    const plan = settled(
      { $type: 'number', g: { hand: { $value: 400 } } },
      { base: { $type: 'fontWeight', a: { $value: 300 } }, g: { $extends: '{base}' } },
    );
    expect(plan).toMatchObject({ unfit: [['g', '$extends']], added: [['base', 'a']] });
    expect(meaning(plan.text)).toEqual({ 'g.hand': ['number', 400], 'base.a': ['fontWeight', 300] });
  });

  it('when it has no type in the export, and its group in the file has one', () => {
    const plan = settled({ g: weights }, { g: { none: { $value: 400 }, typed: number(2) } });
    expect(plan).toMatchObject({ unfit: [['g', 'none']], added: [['g', 'typed']] });
    expect(plan.text).not.toContain('none');
  });

  it('when what it refers to was left out, or changes its type', () => {
    const chain = settled(
      { g: weights },
      { g: { none: { $value: 400 } }, x: { $type: 'fontWeight', $value: '{g.none}' } },
    );
    expect(chain.unfit).toEqual([['g', 'none'], ['x']]);
    const alias = settled(
      { size: number(4), hand: { $value: '{size}' } },
      { size: { $type: 'fontWeight', $value: 4 } },
    );
    expect(alias).toMatchObject({ unfit: [['size']], changed: [] });
  });

  it('when it stands where a group of the file inherits a group, or far along a circle of groups', () => {
    const ours = { a: { b: { c: number(1) } }, g: { $extends: '{a}' } };
    expect(settled(ours, { g: { b: number(2) } })).toMatchObject({ unfit: [['g', 'b']], text: json(ours) });
    const circle = { c: { $ref: '#/b/a' }, b: { $extends: '{c}', a: { $ref: '#/a' } }, a: { a: number(1) } };
    expect(settled(circle, { a: { a: { $value: '{a}' } } })).toMatchObject({ unfit: [['a', 'a']] });
  });

  it('when a group that the file extends comes with a type, whose own tokens keep it', () => {
    const ours = { $type: 'number', g: { $extends: '{base}', hand: { x: { $value: 400 } } } };
    const theirs = { base: { $type: 'fontWeight', hand: { y: { $value: 300 } } } };
    const plan = settled(ours, theirs);
    expect(plan).toMatchObject({ unfit: [['base', '$type']], added: [['base', 'hand', 'y']] });
    expect(meaning(plan.text)).toMatchObject({
      'g.hand.x': ['number', 400],
      'base.hand.y': ['fontWeight', 300],
    });
  });

  it('when the type is not in the format', () => {
    const acme = { $type: 'acme', hand: { $value: 1 } };
    const base = { $type: 'number', a: { $value: 2 } };
    const extended = settled(
      { $type: 'acme', g: { hand: { $value: 1 } } },
      { base, g: { $extends: '{base}' } },
    );
    expect(extended).toMatchObject({ unfit: [['g', '$extends']], kept: [['g', 'hand']] });
    const ours = { brand: { $type: 'acme', $value: 1 }, hand: { $value: '{brand}' } };
    expect(settled(ours, { brand: number(1) })).toMatchObject({ unfit: [['brand']], text: json(ours) });
    expect(settled({ g: acme }, { g: { n: { $value: 1 } } })).toMatchObject({ unfit: [['g', 'n']] });
    const own = settled({ g: acme }, { g: { n: { $type: 'other', $value: 1 } } });
    expect(own).toMatchObject({ unfit: [], added: [['g', 'n']] });
  });

  it('when it refers to nothing yet, and the export has a group there', () => {
    const ours = { hand: { $type: 'acme', $ref: '#/c' } };
    expect(settled(ours, { c: { d: number(1) } })).toMatchObject({ unfit: [['c']], text: json(ours) });
  });

  it('but a token follows the new value of one it refers to, and is told of', () => {
    const plan = settled(
      { brand: number(1), hand: { $value: '{brand}' }, other: number(3) },
      { brand: number(2), other2: number(4) },
    );
    expect(plan).toMatchObject({ changed: [['brand']], following: [['hand']], kept: [['other']], unfit: [] });
    expect(meaning(plan.text)).toMatchObject({ brand: ['number', 2], hand: ['number', 2] });
  });

  it('and leaves out the first, the last or every member of a group with its comma', () => {
    const none = { $value: 400 };
    const theirs = { g: { a: none, b: none, c: number(3), d: none }, h: { x: none } };
    const plan = settled({ g: { $type: 'fontWeight' }, h: { $type: 'fontWeight' } }, theirs);
    expect(plan.unfit).toHaveLength(4);
    expect(JSON.parse(plan.text)).toEqual({
      g: { $type: 'fontWeight', c: number(3) },
      h: { $type: 'fontWeight' },
    });
  });
});

describe('an import keeps what a person wrote', () => {
  it('in a token of theirs, though no token may hold one', () => {
    const ours = { a: { ...number(1), hand: number(7) } };
    const plan = settled(ours, { a: number(2) });
    expect(plan).toMatchObject({ clashes: [['a']], changed: [], text: json(ours) });
  });

  it('beside the value: a description, and the extensions of other tools', () => {
    const mine = { $description: 'by hand', $extensions: { 'com.me': { deep: [1] }, 'com.tool': 1 } };
    const same = settled({ a: { ...number(1), ...mine } }, { a: number(1) });
    expect(same).toMatchObject({ changed: [], added: [] });
    const plan = settled(
      { a: { ...number(1), ...mine } },
      { a: { ...number(2), $extensions: { 'com.tool': 2 } } },
    );
    expect(plan.changed).toEqual([['a']]);
    expect(JSON.parse(plan.text)).toEqual({
      a: { ...number(2), $description: 'by hand', $extensions: { 'com.me': { deep: [1] }, 'com.tool': 2 } },
    });
    const empty = settled(
      { g: { $extensions: { me: 1, you: 2 }, a: number(1) } },
      { g: { $extensions: {} } },
    );
    expect(empty.changed).toEqual([]);
  });

  it('as the type of a group, and says so', () => {
    const plan = settled(
      { g: { $type: 'number', a: { $value: 1 } } },
      { g: { $type: 'fontWeight', b: { $value: 2 } } },
    );
    expect(plan.kept).toEqual([
      ['g', 'a'],
      ['g', '$type'],
    ]);
  });

  it('and refuses a token file past the limit before it parses it', () => {
    expect(planImport(' '.repeat(4_000_001), '{}')).toMatchObject({ side: 'ours', reason: 'too-much' });
  });
});
