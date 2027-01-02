import { describe, expect, it } from 'vitest';
import { quotedCommand } from '../src/core/shown.js';
import { BYTE_ORDER_MARK, splitBom, withoutBom } from '../src/core/text.js';

describe('quotedCommand', () => {
  it('shows an ordinary command as it is typed', () => {
    expect(quotedCommand(['npm', 'run', 'test'])).toBe('"npm run test"');
  });

  it('shows no two commands alike', () => {
    const commands = [
      ['node', 'a b.js'],
      ['node', 'a', 'b.js'],
      ['node a', 'b.js'],
      ['node', '"a', 'b.js"'],
      ['node', 'a\tb.js'],
      ['node', 'a', '', 'b.js'],
      ['node', String.raw`a\" b.js`],
      ['node', 'a" b.js'],
    ];
    expect(new Set(commands.map(quotedCommand)).size).toBe(commands.length);
    expect(quotedCommand(['node', 'a b.js'])).toBe(String.raw`"node \"a b.js\""`);
  });
});

describe('splitBom', () => {
  it.each([
    ['a text with a mark', `${BYTE_ORDER_MARK}{}\r\n`, BYTE_ORDER_MARK, '{}\r\n'],
    ['a text without one', '{}\n', '', '{}\n'],
    ['only a mark', BYTE_ORDER_MARK, BYTE_ORDER_MARK, ''],
    ['an empty text', '', '', ''],
    ['two marks, of which the second is text', BYTE_ORDER_MARK.repeat(2), BYTE_ORDER_MARK, BYTE_ORDER_MARK],
    ['a mark further on', `a${BYTE_ORDER_MARK}`, '', `a${BYTE_ORDER_MARK}`],
  ])('splits %s', (_, text, bom, body) => {
    expect(splitBom(text)).toEqual({ bom, body });
    expect(withoutBom(text)).toBe(body);
  });
});
