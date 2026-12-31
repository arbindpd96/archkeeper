import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { mergeOwnedText } from '../src/core/merge3/merge-text.js';
import { placedConflicts, textWithYours } from '../src/core/merge3/merged-text.js';
import { openConflicts } from '../src/core/merge3/open-conflicts.js';
import { rejectedInFile } from '../src/core/merge3/reject-blocks.js';
import { isKitReject, rejectPath, rejectText } from '../src/core/merge3/reject-text.js';
import { contentHash } from '../src/core/hash.js';
import { emptyLock, type Lock } from '../src/core/lock.js';
import { blockEntry, fileEntry, snapshotOf, TEST_BRAND, TEST_KIT, treeOf } from './plan-fixtures.js';

const KIT = BRAND.displayName;
const CONFLICT = `<<<<<<< yours\nmine\n||||||| base\nold\n=======\nnew\n>>>>>>> ${KIT}@1.1.0\n`;

function conflicted() {
  const outcome = mergeOwnedText({
    base: 'a\nb\nc\nd\ne\n',
    yours: 'mine\nmore\nb\nc\nd\nmine too\n',
    kit: 'kit\nb\nc\nd\n',
  });
  if (outcome.kind !== 'conflict') throw new Error(`expected a conflict, got ${outcome.kind}`);
  return outcome.merged;
}

describe('the .rej file of a merge', () => {
  it("names the line of the user's side of each conflict in the text it is written beside", () => {
    const merged = conflicted();
    const lines = textWithYours(merged).split('\n');
    const placed = placedConflicts(merged);
    expect(placed.map(({ line }) => line)).toEqual([1, 6]);
    for (const { line, conflict } of placed) {
      expect(lines.slice(line - 1, line - 1 + conflict.yours.length)).toEqual(conflict.yours);
    }
  });

  it('is a unified diff of the kit change at each conflict, a side with no lines included', () => {
    expect(rejectText('docs/a.md', placedConflicts(conflicted()), '1.1.0')).toBe(
      [
        '--- docs/a.md',
        `+++ docs/a.md (${KIT}@1.1.0)`,
        '@@ -1,1 +1,1 @@',
        '-a',
        '+kit',
        '@@ -6,1 +6,0 @@',
        '-e',
        '',
      ].join('\n'),
    );
  });

  it('counts the lines of a block from the top of the file, and names the block', () => {
    const text = [
      '# Mine',
      '',
      '<!-- acmekit:begin one -->',
      'x',
      '<!-- acmekit:end one -->',
      '<!-- acmekit:begin two -->',
      'y',
      'z',
      '<!-- acmekit:end two -->',
      '',
    ].join('\r\n');
    const conflict = { yours: ['z'], base: ['old'], kit: ['new'] };
    const found = rejectedInFile('AGENTS.md', text, TEST_BRAND, new Map([['two', [{ line: 2, conflict }]]]));
    expect(found).toEqual([{ line: 8, conflict, block: 'two' }]);
    expect(rejectText('AGENTS.md', found, '1.1.0')).toContain('\n@@ -8,1 +8,1 @@ two\n-old\n+new\n');
  });

  it.each([
    { name: 'the one the kit wrote', text: rejectText('a.md', [], '1.1.0'), isKits: true },
    { name: 'one with CRLF', text: `--- a.md\r\n+++ a.md (${KIT}@2.0.0)\r\n`, isKits: true },
    { name: 'one for another file', text: rejectText('b.md', [], '1.1.0'), isKits: false },
    { name: "patch's own", text: '--- a.md\n+++ a.md\n@@ -1 +1 @@\n', isKits: false },
    { name: 'an empty file', text: '', isKits: false },
  ])('knows $name', ({ text, isKits }) => {
    expect(isKitReject('a.md', text)).toBe(isKits);
  });
});

describe('openConflicts', () => {
  const tree = treeOf(
    ['AGENTS.md', blockEntry('rules', 'kit\n')],
    ['a.md', fileEntry('kit\n')],
    ['b.mjs', fileEntry('kit\n')],
    ['notes.md', fileEntry('kit\n', 'create-only')],
  );
  const block = (body: string): string => `<!-- acmekit:begin rules -->\n${body}<!-- acmekit:end rules -->\n`;
  const open = (
    files: Readonly<Record<string, string>>,
    more: {
      lock?: Lock;
      bases?: ReadonlyMap<string, string>;
      writes?: ReadonlyMap<string, string | null>;
    } = {},
  ): string[] =>
    openConflicts({
      tree,
      snapshot: snapshotOf(files),
      writes: new Map(),
      lock: emptyLock(TEST_KIT),
      bases: new Map(),
      brand: TEST_BRAND,
      ...more,
    });

  it.each([
    { name: 'an owned Markdown file', files: { 'a.md': CONFLICT }, found: ['a.md'] },
    { name: 'a kit block', files: { 'AGENTS.md': block(CONFLICT) }, found: ['AGENTS.md'] },
    {
      name: "the user's own text around a block",
      files: { 'AGENTS.md': CONFLICT + block('kit\n') },
      found: [],
    },
    { name: 'a script, which is never merged', files: { 'b.mjs': CONFLICT }, found: [] },
    { name: "a doc that is the user's own", files: { 'notes.md': CONFLICT }, found: [] },
    {
      name: "a .rej file of the kit's",
      files: { 'a.md': 'mine\n', [rejectPath('a.md')]: rejectText('a.md', [], '1.0.0') },
      found: ['a.md.rej'],
    },
    { name: "a .rej file of another tool's", files: { [rejectPath('a.md')]: 'x\n' }, found: [] },
  ])('looks at $name', ({ files, found }) => {
    expect(open(files)).toEqual(found);
  });

  it('reads what the plan writes, in place of what is there', () => {
    expect(open({ 'a.md': CONFLICT }, { writes: new Map([['a.md', 'kit\n']]) })).toEqual([]);
    expect(open({ 'a.md': 'kit\n' }, { writes: new Map([['a.md', CONFLICT]]) })).toEqual(['a.md']);
    expect(open({ 'a.md': CONFLICT }, { writes: new Map([['a.md', null]]) })).toEqual([]);
  });

  it('does not count an example that the kit version the user still has shows', () => {
    const base = `kit\n${CONFLICT}`;
    const file = { module: 'm', strategy: 'owned', base: contentHash(base) } as const;
    const lock: Lock = { ...emptyLock(TEST_KIT), files: new Map([['a.md', file]]) };
    const bases = new Map([[contentHash(base), base]]);
    expect(open({ 'a.md': `mine\n${CONFLICT}` }, { lock, bases })).toEqual([]);
    expect(open({ 'a.md': `mine\n${CONFLICT}` }, { lock })).toEqual(['a.md']);
  });
});
