import { describe, expect, it } from 'vitest';
import type { InspectFinding, NotChecked } from '../src/core/inspect/finding.js';
import { findingTally, MAX_LISTED } from '../src/core/inspect/listing.js';
import { shownText } from '../src/core/inspect/shown.js';
import { recipeText, TOKEN } from './inspect-texts.js';

const SETTINGS = '.claude/settings.json';

function hook(line: number, more: Partial<InspectFinding> = {}): InspectFinding {
  const words = { problem: 'a command hook.', why: 'It runs.', fix: 'open the file there.' };
  return { id: 'hook-command', kind: 'runs', file: SETTINGS, line, kit: false, ...words, ...more };
}

function gap(file: string, line: number | null = null): NotChecked {
  return { file, line, reason: 'two-readers', problem: 'a key is there twice.' };
}

describe('the listing of what was found', () => {
  it('lists 100 of the flood recipe and counts all 5,001', () => {
    const tally = findingTally();
    const commands = [...recipeText('flood', SETTINGS).matchAll(/"command": "([^"]*)"/g)];
    for (const [index, [, command = '']] of commands.entries()) {
      tally.add(hook(index + 2, { text: shownText(command) }));
    }
    const { counts, findings, complete } = tally.listing();
    expect(counts.runs).toBe(5001);
    expect(findings).toHaveLength(MAX_LISTED);
    expect(complete).toBe(true);
  });

  it('caps each kind on its own, so a flood of one hides no other', () => {
    const tally = findingTally(2);
    for (let line = 1; line <= 9; line += 1) tally.add(hook(line));
    tally.add(hook(99, { kind: 'sends', id: 'mcp-url' }));
    const { counts, findings } = tally.listing();
    expect(findings.map(({ kind, line }) => [kind, line])).toEqual([
      ['runs', 1],
      ['runs', 2],
      ['sends', 99],
    ]);
    expect(counts).toEqual({ runs: 9, allows: 0, sends: 1, unknown: 0, note: 0, notChecked: 0 });
  });

  it('lists the same whatever order the files are read in', () => {
    const items = Array.from({ length: 50 }, (_, index) =>
      hook(index % 7, { file: `${String(index % 5)}/${SETTINGS}`, id: `id-${String(index)}` }),
    );
    const listingOf = (findings: InspectFinding[]): unknown => {
      const tally = findingTally(10);
      findings.forEach(tally.add);
      return tally.listing();
    };
    expect(listingOf(items.toReversed())).toEqual(listingOf(items));
  });

  it("puts the kit's own hooks last, so they push nothing else off the list", () => {
    const tally = findingTally(1);
    tally.add(hook(1, { kit: true }));
    tally.add(hook(2));
    expect(tally.listing().findings.map(({ line }) => line)).toEqual([2]);
    expect(tally.listing().counts.runs).toBe(2);
  });

  it('is not complete as soon as one place was not checked, and caps and counts those too', () => {
    const tally = findingTally(2);
    expect(tally.listing().complete).toBe(true);
    for (const file of ['c', 'a', 'b']) tally.skip(gap(file));
    const { complete, counts, notChecked } = tally.listing();
    expect(complete).toBe(false);
    expect(counts.notChecked).toBe(3);
    expect(notChecked.map(({ file }) => file)).toEqual(['a', 'b']);
  });

  it('holds no raw path of the folder', () => {
    const tally = findingTally();
    const raw = 'a\u001b[2K\u202e\nNothing found.';
    tally.add(hook(1, { file: raw }));
    tally.add(hook(1, { file: `${TOKEN}/${SETTINGS}` }));
    tally.skip(gap(raw));
    const { findings, notChecked } = tally.listing();
    const paths = [...findings, ...notChecked].map(({ file }) => file);
    const shown = String.raw`a\u001b[2K\u202e\nNothing found.`;
    expect(paths).toEqual([shown, '(not shown: it looks like a secret)', shown]);
  });

  it('gives a finding without text no text, and one with text what was left out', () => {
    const tally = findingTally();
    tally.add(hook(1));
    tally.add(hook(2, { text: { text: 'abc', cut: 7 } }));
    expect(tally.listing().findings).toMatchObject([
      { line: 1, text: null, cut: 0 },
      { line: 2, text: 'abc', cut: 7 },
    ]);
  });
});
