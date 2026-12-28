import { chmodSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import fc from 'fast-check';
import { describe, expect, it, onTestFinished } from 'vitest';
import { importAdvice, importText, shown } from '../src/core/doctor/fix-text.js';
import { memoryImports } from '../src/core/memory-imports.js';
import { findingsAt, findingsIn, line, seen } from './doctor-projects.js';
import { canSymlink, realTemp } from './helpers.js';

const PERMISSIONS = process.platform !== 'win32' && process.getuid?.() !== 0;

function withBytes(name: string, bytes: Buffer): string {
  const root = realTemp({ 'CLAUDE.md': `@${name}\n` });
  writeFileSync(path.join(root, name), bytes);
  return root;
}

describe('MEM-08, a memory file Claude Code skips', () => {
  it('is an error for a NUL in a relative import, and a warning in an absolute one and in a rule', () => {
    expect(seen({ 'CLAUDE.md': 'a\n\n@./x\0.md\n' })).toEqual(['MEM-08 error CLAUDE.md:3']);
    expect(seen({ 'CLAUDE.md': '@/x\0.md\n' })).toEqual(['MEM-08 warn CLAUDE.md:1']);
    expect(seen({ '.claude/rules/r.md': '---\npaths: "a"\n---\n@./x\0.md\n' })).toEqual([
      'MEM-08 warn .claude/rules/r.md:4',
    ]);
    expect(seen({ '.claude/rules/r.md': '@./x\0.md\n' })).toEqual(['MEM-08 error .claude/rules/r.md:1']);
  });

  it('is a warning for a paths value that nests itself', () => {
    expect(seen({ '.claude/rules/r.md': '---\npaths: &x [*x]\n---\n' })).toEqual([
      'MEM-08 warn .claude/rules/r.md:2',
    ]);
    expect(seen({ '.claude/rules/r.md': '---\npaths: **/*.py\n---\n' })).toEqual([]);
  });

  it('is a warning for UTF-16, with a byte-order mark or without', () => {
    const text = Buffer.from('# Rules\n', 'utf16le');
    const marked = Buffer.concat([Buffer.from([0xff, 0xfe]), text]);
    const other = Buffer.from('# Rules → here\n', 'utf16le');
    for (const bytes of [marked, text, Buffer.from(text).swap16(), other, Buffer.from(other).swap16()]) {
      expect(findingsAt(withBytes('a.md', bytes)).map(line)).toEqual(['MEM-08 warn a.md:1']);
    }
  });

  it('says nothing of an empty file, of one byte, or of a NUL outside an import', () => {
    expect(seen({ 'CLAUDE.md': '' })).toEqual([]);
    expect(seen({ 'CLAUDE.md': 'x' })).toEqual([]);
    expect(seen({ 'CLAUDE.md': 'a\0b\n' })).toEqual([]);
  });
});

describe('MEM-19, a memory file doctor could not check', () => {
  it('is one past the depth limit, or that is not UTF-8', () => {
    expect(seen({ 'CLAUDE.md': `${'> '.repeat(80)}x\n` })).toEqual(['MEM-19 info CLAUDE.md:-']);
    expect(findingsAt(withBytes('a.md', Buffer.from([0x61, 0xe9, 0x0a]))).map(line)).toEqual([
      'MEM-19 info a.md:-',
    ]);
  });

  it('never says that Claude Code skips a file past the kit limits', () => {
    const [finding] = findingsIn({ 'CLAUDE.md': `${'> '.repeat(80)}x\n` });
    expect(finding?.why).toContain('may still load it');
  });

  it.skipIf(!canSymlink())('is a memory file, a rule or the rules folder linked outside the project', () => {
    const outside = realTemp({ 'a.md': '@./gone.md\n' });
    const root = realTemp({ '.claude/rules/b.md': '' });
    symlinkSync(path.join(outside, 'a.md'), path.join(root, 'CLAUDE.md'));
    symlinkSync(path.join(outside, 'a.md'), path.join(root, '.claude/rules/a.md'));
    symlinkSync(outside, path.join(root, '.claude/rules/more'));
    expect(findingsAt(root).map(line)).toEqual([
      'MEM-19 info .claude/rules/a.md:-',
      'MEM-19 info .claude/rules/more:-',
      'MEM-19 info CLAUDE.md:-',
    ]);
  });

  it.skipIf(!PERMISSIONS)('is a file or a folder of rules that the system refuses to read', () => {
    const root = realTemp({ 'CLAUDE.md': 'x\n', '.claude/rules/shut/a.md': 'x\n' });
    for (const [name, mode] of [
      ['CLAUDE.md', 0o644],
      ['.claude/rules/shut', 0o755],
    ] as const) {
      chmodSync(path.join(root, name), 0);
      onTestFinished(() => {
        chmodSync(path.join(root, name), mode);
      });
    }
    expect(findingsAt(root).map(line)).toEqual([
      'MEM-19 info .claude/rules/shut:-',
      'MEM-19 info CLAUDE.md:-',
    ]);
  });

  it.skipIf(!canSymlink())('is not a CLAUDE.md linked to AGENTS.md, nor rules linked in a circle', () => {
    const root = realTemp({ 'AGENTS.md': 'x\n', '.claude/rules/a.md': 'x\n' });
    symlinkSync('AGENTS.md', path.join(root, 'CLAUDE.md'));
    symlinkSync('.', path.join(root, '.claude/rules/loop'));
    expect(findingsAt(root)).toEqual([]);
  });
});

describe('a memory file under a name that may not load', () => {
  it.skipIf(!canSymlink())('is a warning when it is a link to nothing', () => {
    const root = realTemp({ 'AGENTS.md': '@./gone.md\n', '.claude/rules/b.md': '' });
    symlinkSync('nowhere.md', path.join(root, 'CLAUDE.md'));
    symlinkSync('nowhere.md', path.join(root, '.claude/rules/a.md'));
    expect(findingsAt(root).map(line)).toEqual([
      'MEM-01 warn .claude/rules/a.md:-',
      'MEM-01 warn AGENTS.md:1',
      'MEM-01 warn CLAUDE.md:-',
    ]);
  });

  it('is a warning in another letter case, and its imports are still checked', () => {
    const files = { 'claude.md': '@./gone.md\n', '.claude/Agents.md': '' };
    expect(seen(files)).toEqual([
      'MEM-06 warn .claude/Agents.md:-',
      'MEM-06 warn claude.md:-',
      'MEM-01 warn claude.md:1',
    ]);
    expect(findingsIn(files).at(-2)?.fix).toBe('rename it to CLAUDE.md');
  });
});

describe('a file over 4 MiB', () => {
  it('is reported as one Claude Code skips, not as one doctor could not check', () => {
    const root = realTemp({ 'CLAUDE.md': '@big.md\n', 'big.md': '' });
    truncateSync(path.join(root, 'big.md'), 4_194_305);
    expect(findingsAt(root).map(line)).toEqual(['MEM-11 error big.md:-']);
    truncateSync(path.join(root, 'big.md'), 5_452_595);
    expect(findingsAt(root)[0]?.problem).toMatch(/is 5\.2 MiB, .* although CLAUDE\.md line 1 imports it\.$/);
    truncateSync(path.join(root, 'big.md'), 4_194_304);
    expect(findingsAt(root).filter(({ id }) => id === 'MEM-11')).toEqual([]);
  });
});

describe('importText (#42)', () => {
  it.each([
    ['.claude/CLAUDE.md', 'AGENTS.md', '@../AGENTS.md'],
    ['.claude/rules/a.md', '.claude/b.md', '@../b.md'],
    ['CLAUDE.md', 'my docs/é.md', String.raw`@my\ docs/é.md`],
    ['CLAUDE.md', 'é.md', '@./é.md'],
    ['CLAUDE.md', '~/a.md', '@./~/a.md'],
    ['docs/a.md', 'docs/b/c.md', '@b/c.md'],
  ])('writes in %s the import of %s as %s', (importer, target, written) => {
    expect(importText(importer, target)).toBe(written);
  });

  it('gives none for a name no import can spell', () => {
    for (const name of ['c#.md', 'a\tb.md', 'a\\b.md', 'a\0.md']) {
      expect(importText('CLAUDE.md', name)).toBeUndefined();
    }
  });

  it('never throws, and gives only an import Claude Code reads back whole', () => {
    const name = fc.string({ unit: 'grapheme', minLength: 1 }).filter((one) => !/^\.{1,2}$|\//.test(one));
    fc.assert(
      fc.property(fc.array(name, { minLength: 1, maxLength: 4 }), (names) => {
        const written = importText('docs/a.md', names.join('/'));
        if (written !== undefined) expect(memoryImports(written)).toHaveLength(1);
      }),
    );
  });

  it('shows a long name cut, but writes a long import whole, so that it can be pasted', () => {
    expect(shown('a'.repeat(300))).toHaveLength(201);
    const long = `${'deep/'.repeat(60)}a.md`;
    expect(importAdvice('CLAUDE.md', long, 'write ')).toBe(`write @${long}`);
  });
});
