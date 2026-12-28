import { symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { lexedTokens } from '../src/core/bounded-lexer.js';
import { importText, shown } from '../src/core/doctor/fix-text.js';
import { unclosedBlock, unreadWords } from '../src/core/doctor/line-map.js';
import { findingsAt, findingsIn, line, seen } from './doctor-projects.js';
import { canSymlink, realTemp } from './helpers.js';

const LONG = 400_000;

describe('memory files made to break doctor (#42)', () => {
  it.skipIf(!canSymlink())('ends on links that lead to each other or to themselves', () => {
    const root = realTemp({
      'AGENTS.md': 'x\n',
      '.claude/rules/r.md': '@../../loop/a.md\n\n@../../self.md\n',
    });
    symlinkSync('CLAUDE.local.md', path.join(root, 'CLAUDE.md'));
    symlinkSync('CLAUDE.md', path.join(root, 'CLAUDE.local.md'));
    symlinkSync('loop', path.join(root, 'loop'));
    symlinkSync('self.md', path.join(root, 'self.md'));
    symlinkSync('../rules', path.join(root, '.claude/rules/up'));
    expect(findingsAt(root).map(line)).toEqual([
      'MEM-01 warn .claude/rules/r.md:1',
      'MEM-01 warn .claude/rules/r.md:3',
      'MEM-01 warn CLAUDE.local.md:-',
      'MEM-01 warn CLAUDE.md:-',
    ]);
  });

  it.each([
    ['one long name', `./${'a'.repeat(LONG)}.md`],
    ['many folders', `./${'a/'.repeat(LONG / 2)}b.md`],
    ['many steps up and down', `${'a/../'.repeat(LONG / 5)}b.md`],
    ['many dots', `./${'.md'.repeat(LONG / 3)}`],
    ['many backslashes', `./a.md${'\\_'.repeat(LONG / 2)}`],
  ])('takes a path of 400 kB: %s', (_name, written) => {
    const findings = findingsIn({ 'CLAUDE.md': `@${written}\n`, 'x.md': '' });
    expect(findings.length).toBeLessThanOrEqual(1);
    expect(JSON.stringify(findings).length).toBeLessThan(2_000);
  });

  it('follows a chain of 3,000 imports no further than Claude Code does', () => {
    const chain = Array.from({ length: 3_000 }, (_, index) => [
      index === 0 ? 'CLAUDE.md' : `f${String(index)}.md`,
      `@f${String(index + 1)}.md\n`,
    ]);
    expect(seen(Object.fromEntries(chain) as Record<string, string>)).toEqual(['MEM-05 error f4.md:1']);
  });

  it('calls a file with an encoded lone surrogate not UTF-8, and prints one in a name escaped or whole', () => {
    const root = realTemp({ 'CLAUDE.md': '' });
    writeFileSync(path.join(root, 'CLAUDE.md'), Buffer.from([0x40, 0xed, 0xa0, 0x80, 0x0a]));
    expect(findingsAt(root).map(line)).toEqual(['MEM-19 info CLAUDE.md:-']);
    for (const lone of ['\ud800', '\udc00']) {
      expect(shown(`${lone}.md`)).toContain('.md');
      expect(() => importText('CLAUDE.md', `docs/${lone}.md`)).not.toThrow();
      expect(unreadWords(`"@${lone}.md"\n`, [])).toHaveLength(1);
      expect(unclosedBlock(`\`\`\`\n@${lone}.md\n`, lexedTokens)?.imports ?? []).toHaveLength(0);
    }
  });
});
