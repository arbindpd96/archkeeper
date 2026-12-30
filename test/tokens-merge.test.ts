import { describe, expect, it } from 'vitest';
import { type ImportPlan, planImport } from '../src/core/tokens/import.js';
import { readTokens } from '../src/core/tokens/read.js';
import type { ImportRule } from '../src/core/tokens/rules.js';

function planOf(ours: string | undefined, theirs: string, rules?: readonly ImportRule[]): ImportPlan {
  const plan = planImport(ours, theirs, rules);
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
      ...{ kept: [['size', 'own']], clashes: [], rewritten: [] },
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
    expect(planOf(text, theirs)).toMatchObject({ text, added: [], changed: [], kept: [['hand']] });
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

describe('an import rule', () => {
  const seconds: ImportRule = {
    type: 'duration',
    form: 'invented for this test: a number of seconds',
    rewrite: (value) => (typeof value === 'number' ? { value, unit: 's' } : undefined),
  };

  it('puts a value of its type in the form of the format, and is told', () => {
    const theirs = json({
      a: { $type: 'duration', fast: { $value: 0.5 }, odd: { $value: 'soon' } },
      n: number(1),
    });
    const plan = planOf(undefined, theirs, [seconds]);
    expect(plan.rewritten).toEqual([['a', 'fast']]);
    expect(meaning(plan.text)).toEqual({
      'a.fast': ['duration', { value: 0.5, unit: 's' }],
      n: ['number', 1],
    });
    expect(plan.text).toContain('"soon"');
  });
});
