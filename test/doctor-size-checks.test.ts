import { truncateSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { allFindingsAt, findingsAt, findingsIn, line, seen } from './doctor-projects.js';
import { realTemp } from './helpers.js';

const lines = (count: number): string => 'word\n'.repeat(count);

function estimateOf(files: Record<string, string>): string | undefined {
  return allFindingsAt(realTemp(files)).find(({ id }) => id === 'MEM-13')?.problem;
}

describe('MEM-11, a memory file near the size limit', () => {
  it('is information above 95% of 4 MiB and an error only past it', () => {
    const root = realTemp({ 'CLAUDE.md': '@big.md\n', 'big.md': '' });
    truncateSync(path.join(root, 'big.md'), 3_984_588);
    expect(findingsAt(root).map(line)).not.toContain('MEM-11 info big.md:-');
    truncateSync(path.join(root, 'big.md'), 3_984_589);
    expect(findingsAt(root).map(line)).toContain('MEM-11 info big.md:-');
    truncateSync(path.join(root, 'big.md'), 4_194_305);
    expect(findingsAt(root).map(line)).toEqual(['MEM-11 error big.md:-']);
  });
});

describe('MEM-12, a memory file of 200 lines or more', () => {
  it('counts the lines that load, whatever their line ends', () => {
    expect(seen({ 'CLAUDE.md': lines(199) })).toEqual([]);
    expect(seen({ 'CLAUDE.md': lines(200) })).toEqual(['MEM-12 warn CLAUDE.md:-']);
    expect(seen({ 'CLAUDE.md': lines(200).replaceAll('\n', '\r\n') })).toEqual(['MEM-12 warn CLAUDE.md:-']);
    expect(seen({ 'CLAUDE.md': `${lines(199)}<!-- a\nb -->\n` })).toEqual([]);
  });

  it('does not count the lines of a file whose imports a NUL character hides', () => {
    expect(seen({ 'CLAUDE.md': `${lines(250)}@./a\0b.md\n` })).not.toContain('MEM-12 warn CLAUDE.md:-');
  });

  it('names the chain of an imported file, and never says that text is cut', () => {
    const [found] = findingsIn({ 'CLAUDE.md': '@a.md\n', 'a.md': lines(412) });
    expect(found?.problem).toContain('412 lines in every session (CLAUDE.md > a.md)');
    expect(JSON.stringify(found)).not.toMatch(/truncat|cut|ignored/);
  });

  it('counts a rule only while it loads in every session', () => {
    expect(seen({ '.claude/rules/r.md': lines(200) })).toEqual(['MEM-12 warn .claude/rules/r.md:-']);
    expect(seen({ '.claude/rules/r.md': `---\npaths: "**/*.ts"\n---\n${lines(200)}` })).toEqual([]);
  });
});

describe('MEM-13, what the memory files cost', () => {
  it('adds up each file that loads once, with the three largest', () => {
    const files = {
      'CLAUDE.md': '@a.md @b.md @c.md\n\n@a.md\n<!-- free -->\n',
      'a.md': 'a'.repeat(8_000),
      'b.md': 'b'.repeat(400),
      'c.md': 'c'.repeat(4),
      'docs/other.md': 'o'.repeat(9_999),
    };
    expect(estimateOf(files)).toBe(
      'memory files load about 2,108 tokens in every session (estimate): a.md 2,000, b.md 100, CLAUDE.md 7.',
    );
  });

  it('counts AGENTS.md read by itself and an always-on rule, not a scoped one', () => {
    const rules = { '.claude/rules/r.md': 'r'.repeat(40), '.claude/rules/s.md': '---\npaths: a/*\n---\n' };
    expect(estimateOf({ 'AGENTS.md': 'x'.repeat(80), ...rules })).toContain('about 30 tokens');
  });

  it('says "at least" when a file could not be read, and nothing without a memory file', () => {
    expect(estimateOf({ 'CLAUDE.md': '@deep.md\n', 'deep.md': `${'> '.repeat(80)}x\n` })).toContain(
      'at least',
    );
    expect(estimateOf({ 'README.md': 'x' })).toBeUndefined();
  });
});
