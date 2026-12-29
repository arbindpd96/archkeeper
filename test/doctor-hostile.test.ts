import { symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { doctorView } from '../src/cli/doctor-view.js';
import { lexedTokens } from '../src/core/bounded-lexer.js';
import { importText, shown } from '../src/core/doctor/fix-text.js';
import { unclosedBlock, unreadWords } from '../src/core/doctor/line-map.js';
import { memoryFindings } from '../src/core/doctor/memory-checks.js';
import type { RealPath } from '../src/core/doctor/view.js';
import { findingsAt, findingsIn, line, seen } from './doctor-projects.js';
import { canSymlink, realTemp } from './helpers.js';
import { processorTime, timeLimit } from './time-limit.js';

const LONG = 400_000;

function many(count: number, make: (index: string) => string): string {
  return Array.from({ length: count }, (_, index) => make(String(index))).join('');
}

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

  // Each of these took 5 to 20 seconds while a check compared everything with everything.
  it.each([
    ['200,000 slashes', { 'CLAUDE.md': `\`src/${'/'.repeat(200_000)}a\`\n` }, []],
    [
      '2,000 commands and 2,000 scripts',
      {
        'CLAUDE.md': many(2_000, (index) => `\`npm run scrupt-nome-${index}\`\n\n`),
        'package.json': `{"scripts":{${many(2_000, (index) => `"script-name-${index}":"x",`)}"z":"x"}}`,
      },
      [],
    ],
    [
      '5,000 paths and a folder of 20,000 names',
      { 'CLAUDE.md': many(5_000, (index) => `\`src/gone-${index}.ts\`\n\n`) },
      Array.from({ length: 20_000 }, (_, index) => `file-${String(index)}.ts`),
    ],
  ])('stays quick on %s', (_name, files, names) => {
    const view = doctorView(realTemp({ ...files, 'src/a.ts': '' }), realTemp());
    const walked = { files: names.map((name) => `src/${name}`), capped: false, unread: [] };
    const list = (folder: string): readonly string[] => (folder === 'src' ? names : view.list(folder));
    // Ten thousand look-ups on disk take Windows seconds, so what is not there is answered here: only the checks are timed.
    const real = (file: string): RealPath => (file.includes('gone-') ? { kind: 'missing' } : view.real(file));
    const start = processorTime();
    memoryFindings({ ...view, real, list, walk: () => walked, above: () => [] });
    expect(processorTime() - start).toBeLessThan(timeLimit(3_000));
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
