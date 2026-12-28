import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { mergeBlockBody, type MergeInput, mergeOwnedText } from '../src/core/merge3/merge-text.js';
import { textWithYours } from '../src/core/merge3/merged-text.js';
import { written } from './merge3-helpers.js';

const nested = `<!-- ${BRAND.markerPrefix}:begin other -->\n`;
const versions = (base: string, yours: string, kit: string): MergeInput => ({
  base,
  yours,
  kit,
});

describe('mergeBlockBody', () => {
  it('merges the lines of a block', () => {
    const outcome = mergeBlockBody(versions('a\nb\nc\n', 'mine\nb\nc\n', 'a\nb\nkit\n'), BRAND);
    expect(written(outcome)).toEqual({ kind: 'clean', text: 'mine\nb\nkit\n' });
  });

  it.each([
    { where: 'the base', input: versions(`a\n${nested}`, 'a\nmine\n', 'a\nkit\n') },
    { where: 'the user text', input: versions('a\n', `a\n${nested}`, 'kit\na\n') },
    { where: 'the kit text', input: versions('a\n', 'mine\na\n', `a\n${nested}`) },
    {
      where: 'the kit text of an unchanged block',
      input: versions('a\n', 'a\n', `a\n${nested.toUpperCase()}`),
    },
  ])('does not merge a block marker in $where', ({ input }) => {
    expect(written(mergeBlockBody(input, BRAND))).toEqual({ kind: 'cannot-merge', reason: 'block-markers' });
  });

  it('does not merge a marker of an earlier name of the kit', () => {
    const brand = { markerPrefix: 'new-name', legacySlugs: ['old-name'] };
    const outcome = mergeBlockBody(versions('a\n', 'mine\na\n', 'a\n# old-name:end base\n'), brand);
    expect(written(outcome)).toEqual({ kind: 'cannot-merge', reason: 'block-markers' });
  });

  it('keeps the end marker on a line of its own when the kit text has no final newline', () => {
    const outcome = mergeBlockBody(versions('a\nb\nc\n', 'mine\nb\nc\n', 'a\nb\nkit'), BRAND);
    expect(written(outcome)).toEqual({ kind: 'clean', text: 'mine\nb\nkit\n' });
  });

  it.each([
    {
      name: 'a clean merge',
      input: versions('a\nb\nc\n', 'mine\nb\nc', 'a\nb\nkit\n'),
      text: 'mine\nb\nkit\n',
    },
    { name: 'a kit that adds a blank last line', input: versions('a\n', 'a', 'a\n\n'), text: 'a\n\n' },
    { name: 'a kit with nothing new', input: versions('a\n', 'mine', 'a\n'), text: 'mine\n' },
    {
      name: 'a one-line body in a CRLF file',
      input: { ...versions('a\n', 'mine', 'a\n'), eol: '\r\n' as const },
      text: 'mine\r\n',
    },
  ])('ends the last line of a user body without a final newline: $name', ({ input, text }) => {
    expect(written(mergeBlockBody(input, BRAND))).toEqual({ kind: 'clean', text });
  });

  it('ends the last line after a conflict too, whichever side is written', () => {
    const outcome = mergeBlockBody(versions('a\nb\nc\n', 'mine\nb\nc', 'kit\nb\nc\n'), BRAND);
    if (outcome.kind !== 'conflict') throw new Error(`expected a conflict, got ${outcome.kind}`);
    expect(textWithYours(outcome.merged)).toBe('mine\nb\nc\n');
  });

  it('reads no frontmatter in a body, whose lines follow a marker', () => {
    const body = (key: string, last: string): string => `---\n${key}\nb\nc\n${last}\n---\n`;
    const outcome = mergeBlockBody(versions(body('a', 'd'), body('mine', 'd'), body('a', 'kit')), BRAND);
    expect(written(outcome)).toEqual({ kind: 'clean', text: body('mine', 'kit') });
  });

  it('says when the body still holds a conflict, refused or not', () => {
    const conflict = '<<<<<<< yours\nx\n>>>>>>> kit\n';
    expect(mergeBlockBody(versions('a\n', `a\n${conflict}`, 'a\n'), BRAND).unresolved).toBe(true);
    expect(mergeBlockBody(versions('a\n', `a\n${conflict}`, nested), BRAND).unresolved).toBe(true);
  });

  it('leaves block markers in an owned file alone, where they mark nothing', () => {
    const outcome = mergeOwnedText(versions('a\nb\nc\n', `${nested}b\nc\n`, 'a\nb\nkit\n'));
    expect(written(outcome)).toEqual({ kind: 'clean', text: `${nested}b\nkit\n` });
  });
});
