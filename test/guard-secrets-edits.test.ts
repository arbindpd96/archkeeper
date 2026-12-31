import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { editedText } from '../src/hooks/runtime/secrets/edits.js';

/** What JavaScript's own search makes of an edit, or undefined when `search` is not in the text. */
function expected(text: string, search: string, replacement: string, isAll: boolean): string | undefined {
  if (!text.includes(search)) return undefined;
  return isAll ? text.split(search).join(replacement) : text.replace(search, () => replacement);
}

function edited(text: string, search: string, replacement: string, isAll: boolean): string | undefined {
  const result = editedText(text, [{ old_string: search, new_string: replacement, replace_all: isAll }]);
  return 'text' in result ? result.text : undefined;
}

const words = (minLength: number, maxLength: number): fc.Arbitrary<string> =>
  fc.string({ unit: fc.constantFrom('a', 'b', '$&', '\n', '😀'), minLength, maxLength });

describe('the replay of one edit', () => {
  it('finds and replaces exactly what JavaScript finds and replaces', () => {
    fc.assert(
      fc.property(
        words(0, 40),
        words(1, 6),
        words(0, 4),
        fc.boolean(),
        (text, search, replacement, isAll) => {
          expect(edited(text, search, replacement, isAll)).toBe(expected(text, search, replacement, isAll));
        },
      ),
      { numRuns: 2_000 },
    );
  });

  it.each([
    { name: 'copies that overlap', text: 'ababababa', search: 'aba', all: 'XbXba', first: 'Xbababa' },
    {
      name: 'a copy that starts inside a near miss',
      text: 'aabaabaaa',
      search: 'aabaaa',
      all: 'aabX',
      first: 'aabX',
    },
    { name: 'the whole text', text: 'abc', search: 'abc', all: 'X', first: 'X' },
  ])('replaces $name from left to right', ({ text, search, all, first }) => {
    expect(edited(text, search, 'X', true)).toBe(all);
    expect(edited(text, search, 'X', false)).toBe(first);
  });
});
