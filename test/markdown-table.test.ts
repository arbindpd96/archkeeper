import fc from 'fast-check';
import * as prettier from 'prettier';
import { describe, expect, it } from 'vitest';
import { markdownTable, measuredAsPrettier } from '../src/core/markdown-table.js';

const COMBINING_ACUTE = String.fromCodePoint(0x301);

async function prettierTable(lines: readonly string[]): Promise<string> {
  return prettier.format(`${lines.join('\n')}\n`, { parser: 'markdown' });
}

describe('markdownTable', () => {
  it('pads every column to its widest cell, as Prettier aligns a table', async () => {
    const table = markdownTable([
      ['Command', 'What it does'],
      ['`npm run build`', 'Build'],
      ['`npm run test`', 'Run the tests'],
    ]);
    expect(table).toEqual([
      '| Command         | What it does  |',
      '| --------------- | ------------- |',
      '| `npm run build` | Build         |',
      '| `npm run test`  | Run the tests |',
    ]);
    expect(await prettierTable(table)).toBe(`${table.join('\n')}\n`);
  });

  it('keeps a column at least three wide and pads an empty cell', async () => {
    const table = markdownTable([
      ['a', ''],
      ['`b/`', ''],
    ]);
    expect(table).toEqual(['| a    |     |', '| ---- | --- |', '| `b/` |     |']);
    expect(await prettierTable(table)).toBe(`${table.join('\n')}\n`);
  });

  it('counts a combining accent as no column and the kit’s ellipsis as one, as Prettier does', async () => {
    const table = markdownTable([
      ['Path', 'Purpose'],
      [`\`e${COMBINING_ACUTE}t${COMBINING_ACUTE}e${COMBINING_ACUTE}/\``, ''],
      ['`données/`', ''],
      ['… and 3 more folders', ''],
    ]);
    expect(await prettierTable(table)).toBe(`${table.join('\n')}\n`);
  });

  it('prints any table of measured cells as Prettier leaves it', async () => {
    // Plain text holds no `_` or `*`, which Prettier would rewrite as emphasis; a code span holds any of them.
    const plain = fc.stringMatching(/^[A-Za-z0-9./-]{1,12}$/);
    const code = fc.stringMatching(/^[A-Za-z0-9./_*-]{1,12}$/).map((text) => `\`${text}\``);
    const accented = fc.constantFrom('é', 'ü', 'ñ', 'Ω', 'ж', `a${COMBINING_ACUTE}`, '…');
    const cell = fc
      .tuple(fc.oneof(plain, code), fc.option(accented))
      .map(([text, extra]) => text + (extra ?? ''));
    const rows = fc.integer({ min: 1, max: 3 }).chain((columns) =>
      fc.array(fc.array(fc.oneof(cell, fc.constant('')), { minLength: columns, maxLength: columns }), {
        minLength: 1,
        maxLength: 5,
      }),
    );
    await fc.assert(
      fc.asyncProperty(rows, async (table) => {
        const header = table[0]?.map((text, column) => text || `h${String(column)}`) ?? [];
        const lines = markdownTable([header, ...table.slice(1)]);
        expect(await prettierTable(lines)).toBe(`${lines.join('\n')}\n`);
      }),
      { numRuns: 150 },
    );
  });
});

describe('measuredAsPrettier', () => {
  it.each(['src/', 'données/', 'Ελληνικά/', 'кириллица/', `e${COMBINING_ACUTE}/`])(
    'accepts %s, which Prettier measures one column per character',
    (text) => {
      expect(measuredAsPrettier(text)).toBe(true);
    },
  );

  it.each([
    ['a CJK character', String.fromCodePoint(0x6587)],
    ['an emoji', String.fromCodePoint(0x1f600)],
    ['a Hangul jamo, the first wide character', String.fromCodePoint(0x1100)],
    ['a C1 control character', String.fromCodePoint(0x85)],
  ])('refuses %s', (_kind, text) => {
    expect(measuredAsPrettier(`a${text}`)).toBe(false);
  });
});
