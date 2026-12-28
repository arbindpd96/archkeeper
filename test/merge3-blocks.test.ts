import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { mergeBlockBody, type MergeInput, mergeOwnedText } from '../src/core/merge3/merge-text.js';

const nested = `<!-- ${BRAND.markerPrefix}:begin other -->\n`;
const versions = (base: string, yours: string, kit: string): MergeInput => ({
  base,
  yours,
  kit,
  kitVersion: '0.2.0',
});

describe('mergeBlockBody', () => {
  it('merges the lines of a block', () => {
    const outcome = mergeBlockBody(versions('a\nb\nc\n', 'mine\nb\nc\n', 'a\nb\nkit\n'), BRAND);
    expect(outcome).toEqual({ kind: 'clean', text: 'mine\nb\nkit\n' });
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
    expect(mergeBlockBody(input, BRAND)).toEqual({ kind: 'cannot-merge', reason: 'block-markers' });
  });

  it('does not merge a marker of an earlier name of the kit', () => {
    const brand = { markerPrefix: 'new-name', legacySlugs: ['old-name'] };
    const outcome = mergeBlockBody(versions('a\n', 'mine\na\n', 'a\n# old-name:end base\n'), brand);
    expect(outcome).toEqual({ kind: 'cannot-merge', reason: 'block-markers' });
  });

  it('keeps the end marker on a line of its own when the kit text has no final newline', () => {
    const outcome = mergeBlockBody(versions('a\nb\nc\n', 'mine\nb\nc\n', 'a\nb\nkit'), BRAND);
    expect(outcome).toEqual({ kind: 'clean', text: 'mine\nb\nkit\n' });
  });

  it('leaves block markers in an owned file alone, where they mark nothing', () => {
    const outcome = mergeOwnedText(versions('a\nb\nc\n', `${nested}b\nc\n`, 'a\nb\nkit\n'));
    expect(outcome).toEqual({ kind: 'clean', text: `${nested}b\nkit\n` });
  });
});
