import fc from 'fast-check';
import { type Node, parseTree } from 'jsonc-parser';
import { describe, expect, it } from 'vitest';
import { type ImportPlan, planImport } from '../src/core/tokens/import.js';
import { type Names, namesIn, Outline } from '../src/core/tokens/outline.js';
import { type DesignToken, readTokens } from '../src/core/tokens/read.js';

const name = fc.constantFrom('a', 'b', 'c');
const path = fc.array(name, { minLength: 1, maxLength: 2 });
const type = fc.option(fc.constantFrom('number', 'fontWeight', 'dimension'), { nil: undefined, freq: 3 });
const value = fc.oneof(
  { weight: 5, arbitrary: fc.constantFrom<unknown>(1, 400) },
  fc.constant({ value: 5, unit: 'px' }),
  path.map((names) => `{${names.join('.')}}`),
  path.map((names) => ({ $ref: `#/${names.join('/')}/$value/value` })),
);

/** An object without the keys whose value is undefined, as JSON writes it. */
const plain = (given: unknown): object => JSON.parse(JSON.stringify(given)) as object;

const token = fc.oneof(
  { weight: 5, arbitrary: fc.record({ $type: type, $value: value }).map(plain) },
  fc.record({ $type: type, $ref: path.map((names) => `#/${names.join('/')}`) }).map(plain),
);
const link = fc.oneof(
  { weight: 5, arbitrary: fc.constant(undefined) },
  path.map((names) => `{${names.join('.')}}`),
);
const membersOf = (member: fc.Arbitrary<object>): fc.Arbitrary<Record<string, object>> =>
  fc.dictionary(name, member, { maxKeys: 3 });
const groupOf = (member: fc.Arbitrary<object>): fc.Arbitrary<object> =>
  fc
    .tuple(type, link, membersOf(member))
    .map(([$type, $extends, members]) => plain({ $type, $extends, ...members }));
const file = fc
  .tuple(type, membersOf(fc.oneof(token, groupOf(fc.oneof(token, groupOf(token))))))
  .map(([$type, members]) => JSON.stringify({ $type, ...members }, null, 2));

interface Read {
  readonly tokens: ReadonlyMap<string, DesignToken>;
  readonly misread: ReadonlySet<string>;
}

function read(text: string): Read {
  const found = readTokens(text);
  if (!found.ok) throw new Error(found.problem);
  return {
    tokens: new Map(found.tokens.map((one) => [one.path, one])),
    misread: new Set(found.misread.keys()),
  };
}

function rootOf(text: string): Node {
  const root = parseTree(text);
  if (root === undefined) throw new Error('expected JSON');
  return root;
}

function planOf(ours: string, theirs: string): ImportPlan {
  const plan = planImport(ours, theirs);
  if (!plan.ok) throw new Error(plan.problem);
  return plan;
}

const pathsOf = (list: readonly Names[]): Set<string> => new Set(list.map((names) => names.join('.')));

/** Everything a person wrote is still there, and has its type unless the plan lists it. */
function expectOursKept(ours: string, theirs: string, plan: ImportPlan): void {
  const left = new Outline(rootOf(plan.text));
  for (const names of namesIn(rootOf(ours))) expect(left.at(names), names.join('.')).toBeDefined();
  const [before, said, now] = [read(ours), read(theirs), read(plan.text)];
  const listed = pathsOf(plan.unfit);
  const own = [...before.tokens].filter(([at]) => !said.tokens.has(at) && !said.misread.has(at));
  for (const [at, one] of own) if (!listed.has(at)) expect(now.tokens.get(at)?.type, at).toBe(one.type);
}

/** Every token of the export means what it says there, and none it does not understand means anything. */
function expectTheirsMeant(theirs: string, plan: ImportPlan): void {
  const [said, now, kept] = [read(theirs), read(plan.text), pathsOf(plan.kept)];
  for (const [at, one] of said.tokens) {
    if (kept.has(at)) continue;
    expect(now.tokens.get(at), at).toMatchObject({ type: one.type, value: one.value });
  }
  for (const at of now.tokens.keys()) if (!kept.has(at)) expect(said.misread.has(at), at).toBe(false);
}

describe('an import of any export into any token file', () => {
  it('keeps each type and value, or lists what it did not import; and a second one changes nothing', () => {
    const seen = { whole: 0, partly: 0 };
    fc.assert(
      fc.property(file, file, (ours, theirs) => {
        const plan = planOf(ours, theirs);
        expectOursKept(ours, theirs, plan);
        const isWhole = plan.unfit.length + plan.clashes.length === 0;
        if (isWhole) expectTheirsMeant(theirs, plan);
        // What did not fit beside a token of the file may fit once that token is replaced, so only a whole one settles.
        const again = planOf(plan.text, theirs);
        expectOursKept(plan.text, theirs, again);
        if (isWhole) expect(again.text).toBe(plan.text);
        const isTelling = read(ours).tokens.size > 0 && read(theirs).tokens.size > 0;
        seen[isWhole ? 'whole' : 'partly'] += isTelling ? 1 : 0;
      }),
      { numRuns: 400 },
    );
    // Without this, a generator that makes no token that passes would prove nothing.
    expect(Math.min(seen.whole, seen.partly)).toBeGreaterThan(20);
  });
});
