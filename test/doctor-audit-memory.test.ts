import { symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { doctorView } from '../src/cli/doctor-view.js';
import { BRAND } from '../src/core/brand.js';
import { matchesGlob } from '../src/core/doctor/audit/glob.js';
import { auditAt, audited, auditIn } from './doctor-audit-helpers.js';
import { line, seen, watchedView } from './doctor-projects.js';
import { canSymlink, realTemp, writeFiles } from './helpers.js';

const SETTINGS = '.claude/settings.json';
const RULE = '.claude/rules/a.md';

describe('MEM-20, an import of a folder or a binary file', () => {
  it('reports a folder that a line of its own imports, in a list and a quote too', () => {
    for (const text of ['@docs', '- @docs', '1. @docs', '> @docs', 'Read these:\n\n@docs']) {
      const at = text.split('\n').length;
      expect(audited({ 'CLAUDE.md': `${text}\n`, 'docs/a.md': '' }), text).toEqual([
        `MEM-20 warn CLAUDE.md:${String(at)}`,
      ]);
    }
  });

  it('only notes a folder named in a sentence, and says nothing of a word or a package', () => {
    const files = { 'src/lib/a.ts': '', 'docs/a.md': '', 'acme/ui/a.ts': '' };
    const manifest = { 'package.json': '{"dependencies":{"@acme/ui":"1"}}' };
    expect(audited({ ...files, 'CLAUDE.md': 'Helpers are in @src/lib today\n' })).toEqual([
      'MEM-20 info CLAUDE.md:1',
    ]);
    expect(audited({ ...files, 'CLAUDE.md': 'Ask @docs about it\n' })).toEqual([]);
    expect(audited({ ...files, ...manifest, 'CLAUDE.md': 'Use @acme/ui for buttons\n' })).toEqual([]);
  });

  it('reports a binary file, and says nothing of an extension it does not know', () => {
    const files = { 'logo.png': '', 'a.xyz': '' };
    expect(audited({ ...files, 'CLAUDE.md': '@logo.png\n' })).toEqual(['MEM-20 warn CLAUDE.md:1']);
    expect(audited({ ...files, 'CLAUDE.md': '@a.xyz\n' })).toEqual([]);
  });

  it('leaves an import that is read as another path to MEM-02', () => {
    expect(audited({ 'CLAUDE.md': '@docs/a.md.\n', 'docs/a.md': '' })).toEqual(['MEM-02 error CLAUDE.md:1']);
    const spaced = { 'docs/My/b.md': '', 'docs/My Notes/a.md': '', 'CLAUDE.md': '@docs/My Notes/a.md\n' };
    expect(audited(spaced)).toEqual(['MEM-02 error CLAUDE.md:1']);
  });
});

describe('MEM-21, an import of a private file', () => {
  it.each(['.env', '.env.local', 'id_rsa', 'certs/server.pem', '.npmrc', '.claude/settings.local.json'])(
    'reports @%s, and never opens it',
    (name) => {
      const dir = realTemp({ 'CLAUDE.md': `@${name}\n`, [name]: '{}' });
      const { view, opened } = watchedView(dir);
      const findings = auditAt(dir, view);
      expect(findings.map(line)).toEqual(['MEM-21 warn CLAUDE.md:1']);
      // The settings are read for claudeMdExcludes, and never as an import.
      if (!name.startsWith('.claude/')) expect(opened).not.toContain(name);
    },
  );

  it.each([
    '.aws/config',
    '.ssh/config',
    '.kube/config',
    '.docker/config.json',
    'terraform.tfstate',
    'terraform.tfstate.backup',
  ])('reports @%s, which holds an account or a key', (name) => {
    expect(audited({ 'CLAUDE.md': `@${name}\n`, [name]: '{}' })).toEqual(['MEM-21 warn CLAUDE.md:1']);
  });

  it('says nothing of another file called config, or of a guide in such a folder', () => {
    const files = { 'docs/config.json': '{}', '.docker/README.md': 'Text.\n' };
    expect(audited({ 'CLAUDE.md': '@docs/config.json\n\n@.docker/README.md\n', ...files })).not.toContain(
      'MEM-21 warn CLAUDE.md:1',
    );
  });

  it('says nothing more than MEM-19 of a guide in a folder called secrets', () => {
    expect(audited({ 'CLAUDE.md': '@docs/secrets/guide.md\n', 'docs/secrets/guide.md': '' })).toEqual([
      'MEM-19 info CLAUDE.md:1',
    ]);
  });

  it('says nothing of a private name in backticks', () => {
    expect(audited({ 'CLAUDE.md': 'Copy `@.env.example` first.\n', '.env.example': '' })).toEqual([]);
  });

  it.skipIf(!canSymlink())('reports a link to one by the name it leads to', () => {
    const dir = realTemp({ 'CLAUDE.md': '@notes.md\n', '.env': 'A=1\n' });
    symlinkSync('.env', path.join(dir, 'notes.md'));
    expect(auditAt(dir).map(line)).toEqual(['MEM-21 warn CLAUDE.md:1']);
  });
});

describe('MEM-22, rule frontmatter that Claude Code ignores', () => {
  const src = { 'src/a.ts': '' };

  it.each([
    ['text before it', '# Rule\n\n---\npaths: "src/**"\n---\nBody.\n', 3],
    ['an empty line before it', '\n---\npaths: "src/**"\n---\nBody.\n', 2],
    ['no closing line', '---\npaths: "src/**"\n\nBody.\n', 1],
    ['a bare glob', '---\npaths: **/*.ts\n---\nBody.\n', 2],
    ['a bare glob in a list', '---\ndescription: x\npaths:\n  - "src/**"\n  - *.ts\n---\nBody.\n', 5],
    ['a tab', '---\npaths:\n\t- "src/**"\n---\nBody.\n', 3],
    ['the key of Cursor', '---\nglobs: src/**\n---\nBody.\n', 2],
    ['the key of Copilot', '---\napplyTo: "src/**"\n---\nBody.\n', 2],
    ['the singular', '---\npath: src/**\n---\nBody.\n', 2],
  ])('reports %s', (_name, text, at) => {
    expect(audited({ ...src, [RULE]: text })).toEqual([`MEM-22 warn ${RULE}:${String(at)}`]);
  });

  it.each([
    ['a scope', '---\npaths:\n  - "src/**"\n---\nBody.\n'],
    ['a scope with an anchor', '---\npaths: &all ["src/**"]\n---\nBody.\n'],
    ['an alias with its anchor', '---\nall: &all "src/**"\npaths: *all\n---\nBody.\n'],
    ['a list in a key after it', '---\npaths: "src/**"\nnotes: |\n  - *Short* words\n---\nBody.\n'],
    ['a scope beside the key of another tool', '---\nglobs: src/**\npaths: "src/**"\n---\nBody.\n'],
    ['a glob of every file', '---\nglobs: "**/*"\n---\nBody.\n'],
    ['alwaysApply', '---\nglobs: src/**\nalwaysApply: true\n---\nBody.\n'],
    ['bold text in another key', '---\ndescription: |\n  **Bold** words\npaths: "src/**"\n---\nBody.\n'],
    ['no frontmatter', 'Body.\n'],
    ['a line across the text', '# Rule\n\n---\n\nBody, and paths: too.\n'],
    ['an example of frontmatter', '# Rule\n\n```md\n---\npaths: "src/**"\n---\n```\n'],
  ])('says nothing of %s', (_name, text) => {
    expect(audited({ ...src, [RULE]: text })).toEqual([]);
  });
});

describe('MEM-23, a rule Claude Code never loads', () => {
  it('reports a text file that does not end in .md, at any depth', () => {
    const files = { '.claude/rules/a.mdc': '', '.claude/rules/web/b.txt': '', '.claude/rules/C.MD': '' };
    expect(audited(files).sort()).toEqual([
      'MEM-23 info .claude/rules/C.MD:-',
      'MEM-23 warn .claude/rules/a.mdc:-',
      'MEM-23 warn .claude/rules/web/b.txt:-',
    ]);
  });

  it('says nothing of a rule, a file that is no text, or a text elsewhere', () => {
    const files = {
      [RULE]: '',
      '.claude/rules/.gitkeep': '',
      '.claude/rules/a.png': '',
      '.claude/b.txt': '',
    };
    expect(audited(files)).toEqual([]);
  });
});

describe('MEM-24, paths: outside .claude/rules', () => {
  const text = '---\nname: x\npaths: "src/**"\n---\nBody.\n';

  it('notes it in a memory file and in what one imports', () => {
    expect(audited({ 'CLAUDE.md': text })).toEqual(['MEM-24 info CLAUDE.md:3']);
    expect(audited({ 'CLAUDE.md': '@a.md\n', 'a.md': text })).toEqual(['MEM-24 info a.md:3']);
  });

  it('says nothing of a rule, other frontmatter or a file that never loads', () => {
    expect(audited({ [RULE]: text, 'src/a.ts': '' })).toEqual([]);
    expect(audited({ 'CLAUDE.md': '---\nname: x\n---\nBody.\n', 'a.md': text })).toEqual([]);
    expect(audited({ [RULE]: '@../../a.md\n', 'a.md': text })).toEqual([]);
  });
});

describe('MEM-25, claudeMdExcludes that leaves out a memory file of the project', () => {
  const excluding = (...globs: string[]): Record<string, string> => ({
    [SETTINGS]: JSON.stringify({ claudeMdExcludes: globs }, null, 2),
  });
  const memory = { 'CLAUDE.md': 'x\n' };

  it('reports the pattern at its line, in place of MEM-19', () => {
    expect(audited({ ...memory, ...excluding('**/other/**', '**/CLAUDE.md') })).toEqual([
      `MEM-25 warn ${SETTINGS}:4`,
    ]);
  });

  it('matches the absolute path of the project', () => {
    const dir = realTemp(memory);
    writeFiles(dir, excluding(`${dir.replaceAll('\\', '/')}/CLAUDE.md`));
    expect(auditAt(dir).map(line)).toEqual([`MEM-25 warn ${SETTINGS}:3`]);
    writeFiles(dir, excluding('CLAUDE.md'));
    expect(auditAt(dir).map(line)).toEqual([`MEM-19 info ${SETTINGS}:2`]);
  });

  it('only notes a match that needs * to stand for a name with a dot', () => {
    expect(audited({ '.claude/CLAUDE.md': 'x\n', ...excluding('**/CLAUDE.md') })).toEqual([
      `MEM-25 info ${SETTINGS}:3`,
    ]);
  });

  it('says what it matched, or that it cannot tell', () => {
    const [none] = auditIn({ ...memory, ...excluding('**/other/CLAUDE.md') });
    expect(none?.problem).toContain('none of its patterns matches');
    const [unsure] = auditIn({ ...memory, ...excluding('**/{CLAUDE,x}.md') });
    expect([unsure?.id, unsure?.why]).toEqual([
      'MEM-19',
      expect.stringContaining('does not match its patterns'),
    ]);
  });

  it('still says that broken settings were not checked', () => {
    const deep = '['.repeat(200_000);
    expect(audited({ ...memory, [SETTINGS]: deep })).toEqual([`MEM-19 info ${SETTINGS}:-`]);
  });

  it('keeps the other MEM-19 of a settings file, here one imported as Markdown that nests too deep', () => {
    const text = `/*\n${'> '.repeat(80)}x\n*/\n{ "claudeMdExcludes": ["**/CLAUDE.md"] }\n`;
    expect(audited({ 'CLAUDE.md': `@${SETTINGS}\n`, [SETTINGS]: text })).toEqual([
      `MEM-19 info ${SETTINGS}:-`,
      `MEM-25 warn ${SETTINGS}:4`,
    ]);
  });

  it.each([
    ['**/CLAUDE.md', '/a/b/CLAUDE.md', true],
    ['/a/*/CLAUDE.md', '/a/b/CLAUDE.md', true],
    ['/a/*/CLAUDE.md', '/a/b/c/CLAUDE.md', false],
    ['/a/**', '/a/b/CLAUDE.md', true],
    ['/a/b/C*E.m?', '/a/b/CLAUDE.md', true],
    ['/a/b/C*E.m', '/a/b/CLAUDE.md', false],
    ['/a/b/CLAUDE.md/*', '/a/b/CLAUDE.md', false],
    ['**', '/a/.b/CLAUDE.md', false],
  ])('reads %s on %s as %s', (glob, file, matches) => {
    expect(matchesGlob(glob, file, false)).toBe(matches);
  });
});

describe('MEM-31, instructions that Claude Code loads late or never', () => {
  it('notes the nested memory files once, and none that a memory file imports', () => {
    const files = { 'CLAUDE.md': '@api/CLAUDE.md\n', 'web/CLAUDE.md': '', 'api/CLAUDE.md': '' };
    expect(audited(files)).toEqual(['MEM-31 info web/CLAUDE.md:-']);
    expect(audited({ 'a/CLAUDE.md': '', 'b/CLAUDE.md': '' })).toEqual(['MEM-31 info a/CLAUDE.md:-']);
  });

  it.each([
    '.cursorrules',
    '.cursor/rules/a.mdc',
    '.windsurfrules',
    '.clinerules',
    '.github/copilot-instructions.md',
  ])('notes %s, and nothing when it sends its reader to CLAUDE.md or is imported', (file) => {
    const noted = file.startsWith('.cursor/') ? '.cursor/rules' : file;
    expect(audited({ [file]: 'Use tabs.\n' })).toEqual([`MEM-31 info ${noted}:-`]);
    if (noted !== file) return;
    expect(audited({ [file]: 'Read AGENTS.md first.\n', 'AGENTS.md': '' })).toEqual([]);
    expect(audited({ [file]: 'Use tabs.\n', 'CLAUDE.md': `@${file}\n` })).toEqual([]);
  });
});

describe('the audit beside the checks of an installed project', () => {
  it('gives every finding memoryFindings gives, and those give none of the audit', () => {
    const files = {
      'CLAUDE.md': '@gone.md\n\n@docs\n\nRun `npm run nope`.\n',
      'docs/a.md': '',
      'package.json': '{"scripts":{"test":"x"}}',
    };
    expect(seen(files)).toEqual(['MEM-01 error CLAUDE.md:1', 'MEM-16 warn CLAUDE.md:5']);
    expect(audited(files)).toEqual([
      'MEM-34 info CLAUDE.md:-',
      'MEM-01 error CLAUDE.md:1',
      'MEM-20 warn CLAUDE.md:3',
      'MEM-16 warn CLAUDE.md:5',
    ]);
  });

  it('names no command of the kit in any fix', () => {
    const { markerPrefix } = BRAND;
    const block = `<!-- ${markerPrefix}:begin a -->\n@gone.md\n<!-- ${markerPrefix}:end a -->\n`;
    const findings = auditIn({ 'CLAUDE.md': block, 'AGENTS.md': 'Rules.\n' });
    expect(findings.map(({ id }) => id)).toContain('MEM-01');
    expect(JSON.stringify(findings)).not.toMatch(/npx|--restore/);
  });

  it('reads nothing in the home folder', () => {
    const home = realTemp({ 'CLAUDE.md': '@docs\n', 'docs/a.md': '' });
    expect(auditAt(home, doctorView(home, home)).filter(({ id }) => id !== 'MEM-19')).toEqual([]);
  });
});
