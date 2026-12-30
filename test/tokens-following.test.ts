import { describe, expect, it } from 'vitest';
import { type ImportPlan, planImport } from '../src/core/tokens/import.js';

const acme = (value: unknown): object => ({ $type: 'acme', $value: value });

function planOf(ours: unknown, theirs: unknown): ImportPlan {
  const plan = planImport(JSON.stringify(ours), JSON.stringify(theirs));
  if (!plan.ok) throw new Error(`expected a plan: ${plan.problem}`);
  return plan;
}

describe('a token whose type is not in the format', () => {
  const brand = { ...acme(1), $description: 'old' };

  it('is told of when what it refers to or inherits has a new value, through others too', () => {
    const ours = {
      brand,
      hand: { $value: '{brand}' },
      far: { $value: { $ref: '#/hand/$value' } },
      deep: acme({ inner: ['{brand}'] }),
      g: { a: acme('{brand}') },
      heir: { $extends: '{g}' },
      other: acme(3),
    };
    const { changed, following, kept, unfit } = planOf(ours, { brand: acme(2) });
    expect(changed).toEqual([['brand']]);
    expect(following).toEqual([['hand'], ['far'], ['deep'], ['g', 'a'], ['heir', 'a']]);
    expect(kept).toEqual([['heir'], ['other']]);
    expect(unfit).toEqual([]);
  });

  it('is kept when only the description of what it refers to is new', () => {
    const plan = planOf({ brand, hand: { $value: '{brand}' } }, { brand: { ...brand, $description: 'new' } });
    expect(plan).toMatchObject({ changed: [['brand']], following: [], kept: [['hand']] });
  });

  it('is kept when its own value stands before the one it would inherit', () => {
    const ours = {
      g: { a: acme(1) },
      heir: { $extends: '{g}', a: acme(3) },
      hand: { $value: '{heir.a}' },
    };
    const plan = planOf(ours, { g: { a: acme(2) } });
    expect(plan).toMatchObject({ changed: [['g', 'a']], following: [], kept: [['heir', 'a'], ['hand']] });
  });

  it('is told of when a group on the way extends another one', () => {
    const ours = {
      p: { a: acme(1) },
      q: { a: acme(2) },
      g: { $extends: '{p}' },
      hand: { $value: '{g.a}' },
    };
    const plan = planOf(ours, { g: { $extends: '{q}' } });
    expect(plan.following).toContainEqual(['hand']);
    expect(plan.kept).toEqual([
      ['p', 'a'],
      ['q', 'a'],
    ]);
  });

  it('is kept when what it refers to becomes an alias that ends at the same value', () => {
    const ours = { base: acme(1), brand: acme(1), hand: { $value: '{brand}' } };
    const plan = planOf(ours, { brand: acme('{base}') });
    expect(plan).toMatchObject({ changed: [['brand']], following: [], kept: [['base'], ['hand']] });
  });

  it('is followed through at most 100 references, and a circle is no change', () => {
    const chain = Object.fromEntries(
      Array.from({ length: 150 }, (_, index) => [
        `t${String(index)}`,
        acme(index === 149 ? '{brand}' : `{t${String(index + 1)}}`),
      ]),
    );
    const { following, kept } = planOf(
      { brand, ...chain, x: acme(['{y}', '{y}']), y: acme(['{x}', '{x}']) },
      { brand: acme(2) },
    );
    expect(following).toHaveLength(100);
    expect(following).toContainEqual(['t50']);
    expect(kept).toContainEqual(['t49']);
    expect(kept).toContainEqual(['x']);
  });

  it('does not stop the import where groups extend themselves', () => {
    const a = { $extends: '{a}', a: acme('{b.a}') };
    const b = { $extends: '{a}', a: acme(1), c: acme(1) };
    expect(planOf({ a, b, brand }, { brand: acme(2) }).changed).toEqual([['brand']]);
  });
});
