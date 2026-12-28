import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { mergeBlockBody, mergeOwnedText } from '../src/core/merge3/merge-text.js';
import { toLf } from '../src/core/text.js';
import { writtenText } from './merge3-helpers.js';

const RUNS = { seed: 20261228, numRuns: 2000 };

interface Edit {
  readonly at: number;
  readonly remove: number;
  readonly insert: readonly string[];
}

// Few distinct lines, so blank and repeated ones put the diff's choice of matches to the test.
const sharedLine = fc.constantFrom('', '', '# Title', '- item', 'text', '```', '__proto__');

function editsBy(side: string): fc.Arbitrary<Edit[]> {
  const line = fc.oneof(
    sharedLine,
    fc.nat(30).map((n) => `${side} ${String(n)} é👍`),
  );
  const edit = fc.record({ at: fc.nat(30), remove: fc.nat(3), insert: fc.array(line, { maxLength: 3 }) });
  return fc.array(edit, { maxLength: 4 });
}

function applyEdits(base: readonly string[], edits: readonly Edit[]): string[] {
  const lines = [...base];
  for (const { at, remove, insert } of edits) lines.splice(at % (lines.length + 1), remove, ...insert);
  return lines;
}

const textOf = (lines: readonly string[], ended: boolean): string =>
  lines.join('\n') + (lines.length > 0 && ended ? '\n' : '');

const sides = fc
  .record({
    base: fc.array(fc.oneof(sharedLine, fc.nat(20).map(String)), { maxLength: 25 }),
    mine: editsBy('mine'),
    kit: editsBy('kit'),
    ended: fc.boolean(),
    crlf: fc.boolean(),
  })
  .map(({ base, mine, kit, ended, crlf }) => {
    const yours = textOf(applyEdits(base, mine), ended);
    return {
      base: textOf(base, true),
      yours: crlf ? yours.replaceAll('\n', '\r\n') : yours,
      kit: textOf(applyEdits(base, kit), true),
    };
  });

function countOf(lines: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const line of lines) counts.set(line, (counts.get(line) ?? 0) + 1);
  return counts;
}

function lostLines(source: string, others: readonly string[], result: string): string[] {
  const known = new Set(others.flatMap((other) => toLf(other).split('\n')));
  const kept = countOf(toLf(result).split('\n'));
  return [...countOf(toLf(source).split('\n'))]
    .filter(([line, count]) => !known.has(line) && (kept.get(line) ?? 0) < count)
    .map(([line]) => line);
}

function resolvedWith(side: 'yours' | 'kit', text: string): string {
  const [start, end] = side === 'yours' ? ['<<<<<<< ', '||||||| '] : ['=======', '>>>>>>> '];
  let taking = true;
  const kept: string[] = [];
  for (const line of toLf(text).split('\n')) {
    if (line.startsWith('>>>>>>> ')) taking = true;
    else if (line.startsWith(start)) taking = true;
    else if (line.startsWith(end) || /^(?:<{7} |\|{7} |={7}$)/.test(line)) taking = false;
    else if (taking) kept.push(line);
  }
  return kept.join('\n');
}

describe('3-way merge properties', () => {
  it('gives the other side when one side equals the base', () => {
    fc.assert(
      fc.property(sides, ({ base, yours, kit }) => {
        expect(mergeOwnedText({ base, yours, kit: base })).toEqual({
          kind: 'clean',
          text: yours,
          unresolved: false,
        });
        expect(mergeOwnedText({ base, yours: base, kit })).toEqual({
          kind: 'clean',
          text: kit,
          unresolved: false,
        });
      }),
      RUNS,
    );
  });

  it('changes nothing in a second merge, once the kit version is the base', () => {
    fc.assert(
      fc.property(sides, (input) => {
        const first = mergeOwnedText(input);
        const text = writtenText(first);
        const again = mergeOwnedText({ ...input, base: input.kit, yours: text });
        expect(again).toEqual({ kind: 'clean', text, unresolved: first.kind === 'conflict' });
      }),
      RUNS,
    );
  });

  it('never loses a line only the user wrote, nor hides one only the kit wrote', () => {
    fc.assert(
      fc.property(sides, (input) => {
        const text = writtenText(mergeOwnedText(input));
        expect(lostLines(input.yours, [input.base, input.kit], text)).toEqual([]);
        expect(lostLines(input.kit, [input.base, input.yours], text)).toEqual([]);
      }),
      RUNS,
    );
  });

  it('keeps the line endings of the user text', () => {
    fc.assert(
      fc.property(sides, (input) => {
        const text = writtenText(mergeOwnedText(input));
        if (input.yours.includes('\r\n')) expect(text).not.toMatch(/(?<!\r)\n/);
        else expect(text).not.toContain('\r');
      }),
      RUNS,
    );
  });

  it('merges a block body as it merges a file whose last line is ended', () => {
    fc.assert(
      fc.property(sides, (input) => {
        const eol = input.yours.includes('\r\n') ? '\r\n' : '\n';
        const ended = input.yours === '' || input.yours.endsWith('\n') ? input.yours : input.yours + eol;
        const text = writtenText(mergeBlockBody(input, BRAND));
        expect(text).toBe(writtenText(mergeOwnedText({ ...input, yours: ended })));
        expect(text).toMatch(/^$|\n$/);
      }),
      RUNS,
    );
  });

  it('loses no user line when an interrupted update merges a clean result again from the old base', () => {
    fc.assert(
      fc.property(sides, (input) => {
        const first = mergeOwnedText(input);
        if (first.kind !== 'clean') return;
        // Where lines repeat, diff3 may match them differently the second time and write a conflict.
        const again = writtenText(mergeOwnedText({ ...input, yours: first.text }));
        expect(lostLines(input.yours, [input.base, input.kit], again)).toEqual([]);
      }),
      RUNS,
    );
  });

  it('gives both sides the same merge when they swap places, apart from the order inside a conflict', () => {
    fc.assert(
      fc.property(sides, ({ base, yours, kit }) => {
        const mine = toLf(yours);
        const forward = writtenText(mergeOwnedText({ base, yours: mine, kit }));
        const swapped = writtenText(mergeOwnedText({ base, yours: kit, kit: mine }));
        expect(resolvedWith('yours', forward)).toBe(resolvedWith('kit', swapped));
      }),
      RUNS,
    );
  });

  it('gives a file the whole frontmatter of one side, or does not merge it', () => {
    const keys = fc.constantFrom(
      '',
      '---\nname: a\n---\n',
      '---\nname: b\n---\n',
      '---\nx: 1\nname: a\n---\n',
    );
    fc.assert(
      fc.property(sides, keys, keys, keys, (input, base, mine, kit) => {
        const yours = `${mine}${toLf(input.yours)}`;
        const outcome = mergeOwnedText({ base: base + input.base, yours, kit: kit + input.kit });
        const bothChanged = mine !== base && kit !== base && mine !== kit;
        const same = base + input.base === kit + input.kit;
        expect(outcome.kind === 'cannot-merge').toBe(bothChanged && !same);
        if (outcome.kind === 'cannot-merge') return;
        const expected = mine === base ? kit : mine;
        const text = writtenText(outcome);
        // Where the body is emptied, a user text without a final newline ends at the closing fence.
        expect(`${text}\n`.startsWith(expected)).toBe(true);
        expect(text.slice(expected.length)).not.toContain('---');
      }),
      RUNS,
    );
  });
});
