import { symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findingsAt, findingsIn, line, seen } from './doctor-projects.js';
import { canSymlink, realTemp } from './helpers.js';

const SHARED = '.claude/settings.json';
const PERSONAL = '.claude/settings.local.json';

function excludes(...patterns: string[]): string {
  return JSON.stringify({ model: 'x', claudeMdExcludes: patterns }, null, 2);
}

describe('claudeMdExcludes in project settings, whose patterns doctor does not match', () => {
  it('leaves no error, and says once that doctor cannot tell', () => {
    const files = { 'CLAUDE.md': '@./gone.md\n\n@./style.md.\n', 'style.md': '' };
    expect(seen(files)).toEqual(['MEM-01 error CLAUDE.md:1', 'MEM-02 error CLAUDE.md:3']);
    for (const file of [SHARED, PERSONAL]) {
      expect(seen({ ...files, [file]: excludes('**/CLAUDE.md') })).toEqual([
        `MEM-19 info ${file}:3`,
        'MEM-01 warn CLAUDE.md:1',
        'MEM-02 warn CLAUDE.md:3',
      ]);
    }
  });

  it('says that no memory finding is an error, since doctor lowers them', () => {
    const [found] = findingsIn({ 'CLAUDE.md': '', [SHARED]: excludes('x') });
    expect(found?.why).toContain('no memory finding is an error');
  });

  it('makes a file that never loads uncertain', () => {
    const chain = { 'CLAUDE.md': '@1.md\n', '1.md': '@2.md\n', '2.md': '@3.md\n', '3.md': '@4.md\n' };
    const files = { ...chain, '4.md': '@5.md\n', '5.md': '' };
    expect(seen({ ...files, [SHARED]: excludes('x') })).toEqual([
      `MEM-19 info ${SHARED}:3`,
      'MEM-05 info 4.md:1',
    ]);
  });

  it('changes nothing when it is empty or only named elsewhere', () => {
    const files = { 'CLAUDE.md': '@./gone.md\n' };
    for (const text of [excludes(), '{"env": {"claudeMdExcludes": ["x"]}}', '', '{}']) {
      expect(seen({ ...files, [SHARED]: text })).toEqual(['MEM-01 error CLAUDE.md:1']);
    }
  });

  it('is found in a file with comments, a byte-order mark and CRLF', () => {
    const text = '\ufeff{\r\n  // mine\r\n  "claudeMdExcludes": ["a"],\r\n}\r\n';
    expect(seen({ 'CLAUDE.md': '', [SHARED]: text })).toEqual([`MEM-19 info ${SHARED}:3`]);
  });

  it('may be set where the settings cannot be read, which is said', () => {
    const deep = '['.repeat(200_000);
    const files = { 'CLAUDE.md': '@./gone.md\n', [SHARED]: deep };
    expect(seen(files)).toEqual([`MEM-19 info ${SHARED}:-`, 'MEM-01 warn CLAUDE.md:1']);
  });

  it('is never quoted', () => {
    const findings = findingsIn({ 'CLAUDE.md': '', [PERSONAL]: excludes('private-pattern') });
    expect(findings).toHaveLength(1);
    expect(JSON.stringify(findings)).not.toContain('private-pattern');
  });

  it.skipIf(!canSymlink())('is not looked for in a settings file that links to a private one', () => {
    const root = realTemp({ 'CLAUDE.md': '', '.env': excludes('x'), '.claude/x.md': '' });
    symlinkSync('../.env', path.join(root, SHARED));
    expect(findingsAt(root).map(line)).toEqual([`MEM-19 info ${SHARED}:-`]);
  });
});
