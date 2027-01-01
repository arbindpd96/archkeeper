import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { NEWEST_LINE, npxLine, WORDS } from '../src/core/command-words.js';

describe('WORDS', () => {
  it('has a different short word in small letters for every command', () => {
    const words = Object.values(WORDS);

    expect(new Set(words).size).toBe(words.length);
    for (const word of words) expect(word).toMatch(/^[a-z]{3,6}$/);
  });
});

describe('npxLine', () => {
  it('opens the start screen without a word', () => {
    expect(npxLine()).toBe(`npx ${BRAND.npmName}`);
  });

  it('takes the word from the list and adds the rest as it is', () => {
    expect(npxLine('check')).toBe(`npx ${BRAND.npmName} ${WORDS.check}`);
    expect(npxLine('parts', 'on', 'safety')).toBe(`npx ${BRAND.npmName} ${WORDS.parts} on safety`);
  });
});

describe('NEWEST_LINE', () => {
  it('asks npm for the newest version', () => {
    expect(NEWEST_LINE).toBe(`npx ${BRAND.npmName}@latest`);
  });
});
