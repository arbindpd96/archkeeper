import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { char, refusal } from './fix-plan-helpers.js';

describe('a kit block', () => {
  const [begin, end] = ['begin', 'end'].map((edge) => `<!-- ${BRAND.markerPrefix}:${edge} notes -->`);
  const text = `Mine.\n${String(begin)}\nKit.\n${String(end)}\nAfter.\n`;

  it.each([
    ['a line of the block', 'Kit.', 'Mine now.'],
    ['a line of the block and one outside', `Kit.\n${String(end)}\nAfter.`, `Kit.\n${String(end)}\nNew.`],
    ['its first marker line', String(begin), ''],
    ['part of its last marker line', `${String(end).slice(5)}\nAfter.`, 'After.'],
  ])('is not changed through %s', (_name, old, added) => {
    expect(refusal(text, old, added)).toBe("changes text between the kit's markers, or a marker line");
  });

  it.each([
    [
      'a block of its own',
      'Mine.',
      `${String(begin).replace('notes', 'more')}\n${String(end).replace('notes', 'more')}`,
    ],
    ['one marker', 'After.', String(begin)],
    ['a marker in upper case', 'After.', String(begin).toUpperCase()],
    ['the text a marker line starts with', 'Mine.\n', 'Mine. '],
  ])('is not made or broken by %s', (_name, old, added) => {
    expect(refusal(text, old, added)).toBe('adds or breaks a kit marker');
  });

  it('keeps every draft out of a file whose markers do not pair up', () => {
    expect(refusal(`Mine.\n${String(begin)}\nKit.\n`, 'Mine.', 'New.')).toContain('do not pair up');
  });

  it('leaves the text on both sides free, after a byte-order mark too', () => {
    expect(refusal(`${char(0xfeff)}${text}`, 'Mine.\n', 'New.\n')).toBe('accepted');
    expect(refusal(`${char(0xfeff)}${text}`, 'After.\n', 'New.\n')).toBe('accepted');
  });
});

describe('an import in a kit block', () => {
  const [begin, end] = ['begin', 'end'].map((edge) => `<!-- ${BRAND.markerPrefix}:${edge} notes -->`);
  const text = `Mine.\n${String(begin)}\n@AGENTS.md\n${String(end)}\nAfter.\n`;
  const agents = { 'AGENTS.md': 'Text.\n' };

  it.each([
    ['an open code fence', '```'],
    ['an open code fence of tildes', 'New.\n\n~~~md'],
    ['an open HTML tag', '<pre>'],
  ])('is not switched off by %s above it', (_name, added) => {
    const problem = "stops Claude Code from reading an import between the kit's markers";
    expect(refusal(text, 'Mine.', added, agents)).toBe(problem);
    // Claude Code reads the mark as part of the first line, so the change is on a later one.
    const marked = `${char(0xfeff)}Top.\n\n${text}`.replaceAll('\n', '\r\n');
    expect(refusal(marked, 'Mine.', added, agents)).toBe(problem);
  });

  it('may move with its block, and may be read again after it was off', () => {
    expect(refusal(text, 'Mine.', '```\nNew.\n```\n\nMore.', agents)).toBe('accepted');
    const crlf = text.replaceAll('\n', '\r\n');
    expect(refusal(crlf, 'Mine.\n', 'Longer.\n\nMore.\n', agents)).toBe('accepted');
    expect(refusal(text.replace('Mine.', '```'), '```', 'New.', agents)).toBe('accepted');
  });
});
