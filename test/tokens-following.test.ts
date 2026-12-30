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

  it('does not stop the import where groups extend themselves', () => {
    const a = { $extends: '{a}', a: acme('{b.a}') };
    const b = { $extends: '{a}', a: acme(1), c: acme(1) };
    expect(planOf({ a, b, brand }, { brand: acme(2) }).changed).toEqual([['brand']]);
  });
});
