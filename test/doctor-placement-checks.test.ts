import { describe, expect, it } from 'vitest';
import { unreadWords } from '../src/core/doctor/line-map.js';
import { findingsIn, line, seen } from './doctor-projects.js';

function around(text: string): string[] {
  return seen({ 'CLAUDE.md': text, 'a.md': '' });
}

describe('MEM-03, an import where Claude Code reads none', () => {
  it.each([
    ['a code span on its own line', '`@a.md`\n'],
    ['a code span that is a list item', '- `@a.md`\n'],
    ['a bracket', 'Rules (@a.md)\n'],
    ['a hyphen', 'x-@a.md\n'],
    ['a table cell', '|@a.md|\n'],
    ['struck text', '~~@a.md~~\n'],
    ['quotes', 'Read "@a.md" first\n'],
    ['a quoted path', 'Read @"a.md" first\n'],
    ['an HTML block', '<details>\n@a.md\n</details>\n'],
  ])('warns after or in %s', (_name, text) => {
    const at = text.startsWith('<') ? 2 : 1;
    expect(around(text)).toEqual([`MEM-03 warn CLAUDE.md:${String(at)}`]);
  });

  it('warns in the frontmatter, with CRLF and a byte-order mark', () => {
    expect(around('\ufeff---\r\nsee: @a.md\r\n---\r\n\r\ntext\r\n')).toEqual(['MEM-03 warn CLAUDE.md:2']);
  });

  it.each([
    ['a code span in a sentence', 'Write `@a.md` to import it\n'],
    ['a fence', '```\n@a.md\n```\n'],
    ['a fence in a list', '- x\n\n  ```\n  "@a.md"\n  ```\n'],
    ['indented code', 'x\n\n    @a.md\n'],
    ['a comment', '<!-- @a.md -->\n'],
    ['a comment beside HTML', '<div><!-- "@a.md" --></div>\n'],
    ['a name that is no file', '`@b.md`\n'],
    ['a word that is no path', '(@alice)\n'],
  ])('says nothing of one in %s', (_name, text) => {
    expect(around(text)).toEqual([]);
  });

  it('says nothing when the file loads another way, and is unsure when only a rule imports it', () => {
    expect(around('`@a.md`\n\n@a.md\n')).toEqual([]);
    expect(seen({ 'CLAUDE.md': '`@a.md`\n', 'a.md': '', '.claude/rules/r.md': '@../../a.md\n' })).toEqual([
      'MEM-03 info CLAUDE.md:1',
    ]);
  });

  it('is only information of a nested memory file, which Claude Code loads later, and of what one imports', () => {
    const files = { 'packages/app/CLAUDE.md': '@./a.md\n', 'packages/app/a.md': '', 'lib/AGENTS.md': '' };
    const names = Object.keys(files).map((name) => `- \`@${name}\`\n`);
    expect(seen({ ...files, 'CLAUDE.md': names.join('') })).toEqual([
      'MEM-03 info CLAUDE.md:1',
      'MEM-03 info CLAUDE.md:2',
      'MEM-03 info CLAUDE.md:3',
    ]);
  });

  it("is a warning of the project's own AGENTS.md, which a CLAUDE.md keeps from loading", () => {
    expect(seen({ 'CLAUDE.md': '`@AGENTS.md`\n', 'AGENTS.md': '' })).toEqual(['MEM-03 warn CLAUDE.md:1']);
  });

  it('says nothing of a rule that loads in every session, also for a paths value that is no YAML', () => {
    const memory = { 'CLAUDE.md': '`@.claude/rules/r.md`\n' };
    expect(seen({ ...memory, '.claude/rules/r.md': 'Rule.\n' })).toEqual([]);
    expect(seen({ ...memory, '.claude/rules/r.md': '---\npaths: **/*.py\n---\n' })).toEqual([]);
    expect(seen({ ...memory, '.claude/rules/r.md': '---\npaths: "**/*.py"\n---\n' })).toEqual([
      'MEM-03 info CLAUDE.md:1',
    ]);
  });

  it('leaves out every word of an import whose own place was not found', () => {
    const unplaced = { path: 'a.md', raw: '@a.md', line: 1, offset: undefined };
    expect(unreadWords('"@a.md" and "@b.md"\n', [unplaced]).map((word) => word.path)).toEqual(['b.md']);
  });

  it('never points at a private file', () => {
    expect(seen({ 'CLAUDE.md': '`@./settings.local.json`\n', 'settings.local.json': '{}' })).toEqual([]);
  });

  it('keeps its lines past a link definition and a repeated word', () => {
    expect(around('[x]: a.md "@a.md"\n\ntext\n\n`@a.md`\n').at(-1)).toBe('MEM-03 warn CLAUDE.md:5');
  });

  it('reads many words on one long line, each once', () => {
    const text = `${'(@a.md) '.repeat(20_000)}\n`;
    expect(unreadWords(text, [])).toHaveLength(20_000);
  });

  it('reads an HTML block of many comments', () => {
    const text = `<div>\n${'<!---->'.repeat(70_000)}\n"@a.md"\n</div>\n`;
    expect(unreadWords(text, [])).toEqual([{ path: 'a.md', line: 3, place: 'html' }]);
  });
});

describe('MEM-04, a fence or comment that never closes', () => {
  it.each([
    ['a fence', '# T\n\n```sh\nx\n\n@a.md\n', 3],
    ['a tilde fence', '~~~~\nx\n@a.md\n', 1],
    ['a comment', '# T\n\n<!-- note\n\n@a.md\n', 3],
    ['a fence below frontmatter', '---\nx: 1\n---\n\n```\n@a.md\n', 5],
  ])('warns at %s, naming the imports after it', (_name, text, at) => {
    const findings = findingsIn({ 'CLAUDE.md': text, 'a.md': '' });
    expect(findings.map(line)).toEqual([`MEM-04 warn CLAUDE.md:${String(at)}`]);
    const importLine = text.slice(0, text.indexOf('@')).split('\n').length;
    expect(findings[0]?.problem).toContain(`nothing imported on line ${String(importLine)} loads`);
  });

  it.each([
    ['closes', '```\n@a.md\n```\n'],
    ['closes with a longer fence', '```\n@a.md\n`````\n'],
    ['hides no import', '```\nnpm test\n'],
    ['hides only a mention', '```\nask @alice\n'],
    ['is a closed comment', '<!-- @a.md -->\n'],
  ])('says nothing of one that %s', (_name, text) => {
    expect(around(text)).toEqual([]);
  });
});
