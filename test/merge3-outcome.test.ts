import { describe, expect, it } from 'vitest';
import { type MergeInput, mergeOwnedText } from '../src/core/merge3/merge-text.js';
import { textWithYours } from '../src/core/merge3/merged-text.js';
import { holdsUnresolvedConflict } from '../src/core/merge3/unresolved.js';
import { KIT_VERSION, written, writtenText } from './merge3-helpers.js';

const BOM = '\u{feff}';
const FULL_CONFLICT = '<<<<<<< HEAD\nb\n=======\nx\n>>>>>>> main\n';

function conflicted(input: MergeInput) {
  const outcome = mergeOwnedText(input);
  if (outcome.kind !== 'conflict') throw new Error(`expected a conflict, got ${outcome.kind}`);
  return outcome;
}

describe('a text that still holds a conflict', () => {
  const first = writtenText(
    mergeOwnedText({ base: 'a\nb\nc\nd\n', yours: 'a\nmine\nc\nd\n', kit: 'a\nkit\nc\nd\n' }),
  );

  it('merges a later kit change cleanly, and still holds the conflict', () => {
    const kit = 'a\nkit\nc\nnewer\n';
    const outcome = mergeOwnedText({ base: 'a\nkit\nc\nd\n', yours: first, kit });
    const text = first.replace('d\n', 'newer\n');
    expect(outcome).toEqual({ kind: 'clean', text });
    expect(holdsUnresolvedConflict(text, [kit])).toBe(true);
  });

  it.each([
    { name: 'an earlier update wrote it', text: first },
    { name: 'the text has CRLF line endings', text: first.replaceAll('\n', '\r\n') },
    { name: 'it starts on the first line, after a byte-order mark', text: `${BOM}${FULL_CONFLICT}` },
    { name: 'git wrote the conflict', text: `a\n${FULL_CONFLICT}c\nd\n` },
  ])('is found when $name', ({ text }) => {
    expect(holdsUnresolvedConflict(text, ['a\nkit\nc\nd\n'])).toBe(true);
  });

  it.each([
    { name: 'a heading underline', text: 'Project\n=======\n' },
    { name: 'an opening marker alone', text: '<<<<<<< HEAD\nb\n' },
    { name: 'a closing marker before an opening one', text: '>>>>>>> main\n<<<<<<< HEAD\n' },
    { name: 'indented markers', text: '  <<<<<<< HEAD\n  >>>>>>> main\n' },
  ])('does not take $name for one', ({ text }) => {
    expect(holdsUnresolvedConflict(text, ['a\n'])).toBe(false);
  });

  it('does not take an example in a kit text for one, but finds one beside it', () => {
    const kit = `a\nb\n${FULL_CONFLICT}`;
    expect(holdsUnresolvedConflict(`mine\n${kit}`, [kit])).toBe(false);
    expect(holdsUnresolvedConflict(`mine\n${kit}`, ['a\n', kit])).toBe(false);
    expect(holdsUnresolvedConflict(`${kit}${FULL_CONFLICT}`, [kit])).toBe(true);
  });

  it('finds one in place of an example the user deleted, where the kit has as many', () => {
    const kit = `a\nb\n${FULL_CONFLICT}`;
    const other = FULL_CONFLICT.replace('x', 'y');
    expect(holdsUnresolvedConflict(`a\nb\n${other}`, [kit])).toBe(true);
  });

  const fenced = (text: string): string => `a\n\n\`\`\`text\n${text}\`\`\`\n\nz\n`;

  it.each([
    { name: 'as git writes it', text: fenced(FULL_CONFLICT) },
    { name: 'with a base', text: fenced(FULL_CONFLICT.replace('=======', '||||||| base\nold\n=======')) },
    { name: 'with CRLF, under frontmatter', text: `---\nname: a\n---\n${fenced(FULL_CONFLICT)}` },
  ])('does not take an example in a code block for one, $name', ({ name, text }) => {
    const spelled = name.includes('CRLF') ? text.replaceAll('\n', '\r\n') : text;
    expect(holdsUnresolvedConflict(spelled, ['a\n'])).toBe(false);
    expect(holdsUnresolvedConflict(`${spelled}${FULL_CONFLICT}`, ['a\n']), 'a real one after it').toBe(true);
  });

  it('finds one that update wrote inside a code block, and one that a code block shows only a part of', () => {
    expect(holdsUnresolvedConflict(fenced(first), ['a\n'])).toBe(true);
    const split = FULL_CONFLICT.replace('b\n', '```\nb\n```\n');
    expect(holdsUnresolvedConflict(split, ['a\n'])).toBe(true);
  });

  const markers = first.split('\n').filter((line) => /^(?:<{7}|\|{7}|>{7})/u.test(line));

  it.each(markers)('is found while only %j is left of it, in a code block too', (marker) => {
    expect(holdsUnresolvedConflict(`a\nmine\n${marker}\nc\n`, ['a\n'])).toBe(true);
    expect(holdsUnresolvedConflict(fenced(`${marker}\n`), ['a\n'])).toBe(true);
  });

  it.each(markers)('is found when only %j was deleted', (marker) => {
    expect(holdsUnresolvedConflict(first.replace(`${marker}\n`, ''), ['a\n'])).toBe(true);
  });

  it('is resolved with only its middle line left, which may underline a heading', () => {
    const left = first.split('\n').filter((line) => !markers.includes(line));
    expect(left).toContain('=======');
    expect(holdsUnresolvedConflict(left.join('\n'), ['a\n'])).toBe(false);
  });
});

describe('YAML frontmatter', () => {
  const skill = (keys: string, body = 'one\ntwo\nthree\n'): string => `---\n${keys}---\n${body}`;
  const base = skill('name: why\nmodel: a\n');

  it.each([
    { name: 'the same key differently', yours: 'name: why\nmodel: b\n', kit: 'name: why\nmodel: c\n' },
    {
      name: 'lines apart, which would give a key twice',
      yours: 'x: 1\nname: why\nmodel: a\n',
      kit: 'name: why\nmodel: a\nx: 2\n',
    },
  ])('is not merged when both sides changed $name', ({ yours, kit }) => {
    const outcome = mergeOwnedText({ base, yours: skill(yours), kit: skill(kit) });
    expect(outcome).toEqual({ kind: 'cannot-merge', reason: 'frontmatter' });
  });

  it('is not merged when the user broke or removed it and the kit changed it', () => {
    const kit = skill('name: why\nmodel: b\n');
    for (const yours of ['one\ntwo\nthree\n', '---\nname: why\none\ntwo\nthree\n']) {
      expect(written(mergeOwnedText({ base, yours, kit }))).toEqual({
        kind: 'cannot-merge',
        reason: 'frontmatter',
      });
    }
  });

  it('comes from the side that changed it, while the bodies merge', () => {
    const changed = skill('name: why\nmodel: b\n', 'mine\ntwo\nthree\n');
    const kitBody = skill('name: why\nmodel: a\n', 'one\ntwo\nkit\n');
    const text = skill('name: why\nmodel: b\n', 'mine\ntwo\nkit\n');
    expect(written(mergeOwnedText({ base, yours: changed, kit: kitBody }))).toEqual({ kind: 'clean', text });
    expect(written(mergeOwnedText({ base, yours: kitBody, kit: changed }))).toEqual({ kind: 'clean', text });
  });

  it('merges when both sides changed it alike', () => {
    const yours = skill('name: why\nmodel: b\n', 'mine\ntwo\nthree\n');
    const kit = skill('name: why\nmodel: b\n', 'one\ntwo\nkit\n');
    const text = skill('name: why\nmodel: b\n', 'mine\ntwo\nkit\n');
    expect(written(mergeOwnedText({ base, yours, kit }))).toEqual({ kind: 'clean', text });
  });

  it('stays at the top when the user added it and the first lines conflict', () => {
    const text = writtenText(mergeOwnedText({ base: 'a\n', yours: '---\nx: 1\n---\nmine\n', kit: 'kit\n' }));
    expect(text).toMatch(/^---\nx: 1\n---\n<{7} yours\nmine\n/);
  });
});

describe('the regions of a conflict', () => {
  const input = { base: 'a\nb\nc\nd\ne\n', yours: 'mine\nb\nc\nyours\ne\n', kit: 'a\nb\nnew\nkit\ne\n' };

  it('hold every side and its place, which --conflict rej needs', () => {
    const { merged } = conflicted(input);
    expect(merged.regions).toEqual([
      { kind: 'lines', lines: ['mine', 'b'] },
      { kind: 'conflict', yours: ['c', 'yours'], base: ['c', 'd'], kit: ['new', 'kit'] },
      { kind: 'lines', lines: ['e'] },
    ]);
    expect(textWithYours(merged)).toBe('mine\nb\nc\nyours\ne\n');
  });

  it('can be written without markers where a line already reads as one', () => {
    const yours = `${BOM}a\r\nmine\r\n=======`;
    const outcome = conflicted({ base: 'a\nb\n=======\n', yours, kit: 'a\nkit\n=======\n' });
    expect(written(outcome)).toEqual({ kind: 'cannot-merge', reason: 'conflict-markers' });
    expect(textWithYours(outcome.merged)).toBe(yours);
  });

  it('do not hold the kit version, which only the closing marker names', () => {
    expect(writtenText(conflicted(input))).toContain(`@${KIT_VERSION}\n`);
  });
});

describe('a byte-order mark', () => {
  it.each([
    { name: 'every side', base: `${BOM}a\nb\nc\n`, yours: `${BOM}mine\nb\nc\n`, kit: `${BOM}a\nb\nkit\n` },
    { name: 'the kit sides only', base: `${BOM}a\nb\nc\n`, yours: 'mine\nb\nc\n', kit: `${BOM}a\nb\nkit\n` },
    { name: 'the base only', base: `${BOM}a\nb\nc\n`, yours: 'a\nb\nmine\n', kit: 'kit\nb\nc\n' },
  ])('on $name makes no conflict, and the user keeps their own', ({ base, yours, kit }) => {
    const outcome = written(mergeOwnedText({ base, yours, kit }));
    expect(outcome.kind).toBe('clean');
    expect('text' in outcome && outcome.text.startsWith(BOM)).toBe(yours.startsWith(BOM));
    expect('text' in outcome && outcome.text.lastIndexOf(BOM)).toBeLessThan(1);
  });
});
