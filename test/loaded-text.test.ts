import { describe, expect, it } from 'vitest';
import { loadedText } from '../src/core/loaded-text.js';
import { processorTime, timeLimit } from './time-limit.js';

describe('loadedText', () => {
  it.each([
    ['a marker line', '<!-- kit:begin a -->\nRules.\n<!-- kit:end a -->\n', 'Rules.\n'],
    ['an indented comment', 'a\n  <!-- b -->  \nc', 'a\nc'],
    ['a comment that spans lines', 'a\n<!-- b\n\nc -->\nd', 'a\nd'],
    ['two comments that span lines', '<!--\na\n-->\nb\n<!--\nc\n-->\nd', 'b\nd'],
    ['CRLF line ends', 'a\r\n<!-- b\r\nc -->\r\nd', 'a\nd'],
  ])('drops %s', (_name, text, kept) => {
    expect(loadedText(text)).toBe(kept);
  });

  it.each([
    ['a comment that starts mid-line', 'a <!-- b -->\nc'],
    ['a comment with text after it on its line', '<!-- a --> b\nc'],
    ['a comment that spans lines with text after it', '<!-- a\nb --> c\nd'],
    ['an unclosed comment', 'a\n<!-- b\nc'],
    ['a comment that only an overlapping --> would close', '<!-->\na'],
  ])('keeps %s', (_name, text) => {
    expect(loadedText(text)).toBe(text);
  });

  it('drops a closed comment after one that text follows', () => {
    expect(loadedText('<!--\na --> b\n<!--\nc -->\nd')).toBe('<!--\na --> b\nd');
  });

  it.each([
    ['unclosed comments', '<!--\n'.repeat(400_000)],
    [
      'comments closed by one line with text after it',
      `${'<!--\n'.repeat(400_000)}-->${' '.repeat(400_000)}x`,
    ],
  ])('reads %s within a second', (_name, text) => {
    const started = processorTime();
    expect(loadedText(text)).toBe(text);
    expect(processorTime() - started).toBeLessThan(timeLimit(1_000));
  });
});
