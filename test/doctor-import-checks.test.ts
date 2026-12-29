import { symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryFindings } from '../src/core/doctor/memory-checks.js';
import { findingsAt, findingsIn, line, seen, watchedView, withoutEstimate } from './doctor-projects.js';
import { canSymlink, foldsCase, realTemp, tempRepo, writeFiles } from './helpers.js';

function fixOf(files: Record<string, string>): string | undefined {
  return findingsIn(files)[0]?.fix;
}

describe('MEM-01, an import of a missing file', () => {
  it.each(['./gone', '../gone.md', 'docs/gone.md', 'gone.yaml', './é.md'])('reports @%s', (name) => {
    const files = { 'docs/x.md': `@${name}\n`, 'CLAUDE.md': '\n@docs/x.md\n' };
    expect(seen(files)).toEqual(['MEM-01 error docs/x.md:1']);
  });

  it.each([
    'alice',
    'types/node',
    'param',
    'pytest.fixture',
    '<name>.md',
    'docs/{topic}.md',
    'docs/$TOPIC.md',
    'x`y`',
    '(a).md',
  ])('says nothing of @%s', (word) => {
    expect(seen({ 'CLAUDE.md': `Ask @${word} now\n` })).toEqual([]);
  });

  it('says nothing of a word that starts with a dependency, and is unsure when package.json is broken', () => {
    const memory = { 'CLAUDE.md': 'Extend @tsconfig/node22/tsconfig.json there\n' };
    const manifest = JSON.stringify({ devDependencies: { '@tsconfig/node22': '1' } });
    expect(seen({ ...memory, 'package.json': manifest })).toEqual([]);
    expect(seen({ ...memory, 'package.json': '{' })).toEqual(['MEM-01 info CLAUDE.md:1']);
    expect(seen(memory)).toEqual(['MEM-01 error CLAUDE.md:1']);
  });

  it('looks for the dependency in each package around the file, and is unsure in a workspace', () => {
    const word = 'Extend @acme/base/tsconfig.json there\n';
    const manifest = JSON.stringify({ dependencies: { '@acme/base': '1' } });
    const root = { 'CLAUDE.md': '@app/a.md\n', 'package.json': '{}' };
    expect(seen({ ...root, 'app/a.md': word, 'app/package.json': manifest })).toEqual([]);
    expect(seen({ ...root, 'app/a.md': word, 'lib/package.json': manifest })).toEqual([
      'MEM-01 error app/a.md:1',
    ]);
    for (const workspace of [
      { 'package.json': '{"workspaces": ["*"]}' },
      { 'pnpm-workspace.yaml': 'packages: [lib]\n' },
    ]) {
      expect(seen({ ...workspace, 'CLAUDE.md': word, 'lib/package.json': manifest })).toEqual([
        'MEM-01 info CLAUDE.md:1',
      ]);
    }
  });

  it('is a warning in a rule and in an AGENTS.md that Claude Code reads by itself', () => {
    expect(seen({ '.claude/rules/a.md': '@./gone.md\n' })).toEqual(['MEM-01 warn .claude/rules/a.md:1']);
    expect(seen({ 'AGENTS.md': '@./gone.md\n' })).toEqual(['MEM-01 warn AGENTS.md:1']);
    expect(seen({ 'AGENTS.md': '@./gone.md\n', 'CLAUDE.md': '@AGENTS.md\n' })).toEqual([
      'MEM-01 error AGENTS.md:1',
    ]);
  });

  it('is only information for an ignored, built or installed file and one in a submodule', () => {
    const imports = ['./tmp/a.md', './dist/a.md', './node_modules/p/a.md', './sub/a.md', './kept/a.md'];
    const repo = tempRepo({
      '.gitignore': 'tmp/\n',
      'CLAUDE.md': `${imports.map((one) => `@${one}`).join('\n')}\n`,
    });
    writeFiles(repo, { 'sub/.git': '' });
    expect(findingsAt(repo).map(({ severity }) => severity)).toEqual([
      'info',
      'info',
      'info',
      'info',
      'error',
    ]);
  });

  it('offers the one file with that name, or the same path from the root, as an import that works', () => {
    expect(fixOf({ 'CLAUDE.md': '@docs/style.md\n', 'docs/guides/style.md': '' })).toBe(
      'change it to @docs/guides/style.md (a file with that name), or delete the line.',
    );
    expect(fixOf({ '.claude/CLAUDE.md': '@AGENTS.md\n', 'AGENTS.md': '', 'docs/AGENTS.md': '' })).toBe(
      'change it to @../AGENTS.md (a file with that name), or delete the line.',
    );
    expect(fixOf({ 'CLAUDE.md': '@a.md\n', 'x/a.md': '', 'y/a.md': '' })).toBe(
      'correct the path, or delete the line.',
    );
  });

  it('never offers a private file', () => {
    expect(fixOf({ 'CLAUDE.md': '@./settings.local.json\n', '.claude/settings.local.json': '{}' })).toBe(
      'correct the path, or delete the line.',
    );
  });

  it.skipIf(!canSymlink())('follows a linked folder, and says a dangling link is missing', () => {
    const root = realTemp({
      'CLAUDE.md': '@docs/a.md\n\n@./gone.md\n',
      'guide/a.md': '@./b.md\n',
      'guide/b.md': '',
    });
    symlinkSync('guide', path.join(root, 'docs'));
    symlinkSync('nowhere', path.join(root, 'gone.md'));
    expect(findingsAt(root).map(line)).toEqual(['MEM-01 error CLAUDE.md:3']);
  });

  it.skipIf(!canSymlink())(
    'is an error past a linked folder that leads nowhere, unless git ignores the link',
    () => {
      const files = { 'CLAUDE.md': '@docs/a.md\n', '.gitignore': 'docs\n' };
      const outside = realTemp({ 'CLAUDE.md': files['CLAUDE.md'] });
      const ignored = tempRepo(files);
      const shared = tempRepo({ 'CLAUDE.md': files['CLAUDE.md'] });
      for (const root of [outside, ignored, shared]) symlinkSync('nowhere', path.join(root, 'docs'));
      expect(findingsAt(outside).map(line)).toEqual(['MEM-01 error CLAUDE.md:1']);
      expect(findingsAt(shared).map(line)).toEqual(['MEM-01 error CLAUDE.md:1']);
      expect(findingsAt(ignored).map(line)).toEqual(['MEM-01 info CLAUDE.md:1']);
      expect(findingsAt(ignored)[0]?.why).toContain('git ignores that path');
    },
  );

  it('says nothing of a folder or of a file that is no text', () => {
    expect(seen({ 'CLAUDE.md': '@./docs and @./logo.png\n', 'docs/a.md': '', 'logo.png': '' })).toEqual([]);
  });
});

describe('MEM-02, an import path the grammar changes', () => {
  it.each([
    ['See @docs/a.md.', 'docs/a.md', '@docs/a.md'],
    ['(see @docs/a.md),', 'docs/a.md', '@docs/a.md'],
    ['Read @Design Docs/api.md first', 'Design Docs/api.md', String.raw`@Design\ Docs/api.md`],
    [String.raw`Read @docs\guide.md first`, 'docs/guide.md', '@docs/guide.md'],
    [String.raw`Read @my\_file.md first`, 'my_file.md', '@my_file.md'],
    ["Follow @docs/a.md's rules", 'docs/a.md', '@docs/a.md'],
  ])('reports %s', (text, file, written) => {
    const findings = findingsIn({ 'CLAUDE.md': `${text}\n`, [file]: '' });
    expect(findings.map(line)).toEqual(['MEM-02 error CLAUDE.md:1']);
    const start = file.includes(' ') ? 'write' : 'end the import with a space or a line break:';
    expect(findings[0]?.fix).toBe(`${start} ${written}`);
  });

  it('is only information when another import loads the file', () => {
    expect(seen({ 'CLAUDE.md': 'See @a.md.\n\n@a.md\n', 'a.md': '' })).toEqual(['MEM-02 info CLAUDE.md:1']);
  });

  it('says that a section loads the whole file', () => {
    expect(seen({ 'CLAUDE.md': '@a.md#rules\n', 'a.md': '' })).toEqual(['MEM-02 info CLAUDE.md:1']);
    expect(seen({ 'CLAUDE.md': '@a.md#\n', 'a.md': '' })).toEqual([]);
    expect(seen({ 'CLAUDE.md': '@my\\ a.md#rules\n', 'my a.md': '' })).toEqual(['MEM-02 info CLAUDE.md:1']);
    expect(seen({ 'CLAUDE.md': 'See [@a.md](a.md#setup)\n', 'a.md': '' })).toEqual([]);
  });

  it('is only a warning of a word that lacks its extension, and says nothing of a folder', () => {
    expect(seen({ 'CLAUDE.md': 'Read @README first\n', 'README.md': '' })).toEqual([
      'MEM-02 warn CLAUDE.md:1',
    ]);
    expect(seen({ 'CLAUDE.md': 'Read @docs first\n', 'docs.md': '', 'docs/a.md': '' })).toEqual([]);
  });

  it('says nothing where no reading names a file, and never points at a private one', () => {
    expect(seen({ 'CLAUDE.md': 'ask @alice to review\n', 'review.md': '' })).toEqual([]);
    expect(
      seen({ 'CLAUDE.md': 'See @.claude/settings.local.json.\n', '.claude/settings.local.json': '' }),
    ).toEqual([]);
  });
});

describe('MEM-06, an import in another letter case', () => {
  it('warns, names the file and still counts it as loaded', () => {
    const findings = findingsIn({
      'CLAUDE.md': '@DOCS/Guide.md\n\n`@docs/guide.md`\n',
      'docs/guide.md': '@./gone.md\n',
    });
    expect(findings.map(line)).toEqual(['MEM-06 warn CLAUDE.md:1', 'MEM-01 error docs/guide.md:1']);
    expect(findings[0]?.fix).toBe('write @docs/guide.md');
  });

  it.skipIf(foldsCase())('says nothing when two names match', () => {
    expect(seen({ 'CLAUDE.md': '@A.MD\n', 'a.md': '', 'A.md': '' })).toEqual(['MEM-01 error CLAUDE.md:1']);
  });
});

describe('MEM-07, an import from outside the project', () => {
  it.each(['~/notes.md', '/etc/notes.md', 'C:/notes.md', '../notes.md', '//server/a.md', '/net/a.md'])(
    'gives information on @%s',
    (name) => {
      expect(seen({ 'CLAUDE.md': `@${name}\n` })).toEqual(['MEM-07 info CLAUDE.md:1']);
    },
  );

  it('says that Claude Code may refuse a network or device path', () => {
    const whyOf = (name: string): string | undefined => findingsIn({ 'CLAUDE.md': `@${name}\n` })[0]?.why;
    expect(whyOf('//server/a.md')).toContain('may also refuse');
    expect(whyOf('/network/a.md')).toContain('may also refuse');
    expect(whyOf('/networks/a.md')).not.toContain('may also refuse');
  });

  it('says nothing of a path alias in prose, and names the alias where the word has a text extension', () => {
    expect(seen({ 'CLAUDE.md': 'Import from @/lib/utils and @/components\n' })).toEqual([]);
    expect(fixOf({ 'CLAUDE.md': 'See @/lib/utils.ts\n' })).toContain('path alias in code');
    expect(fixOf({ 'CLAUDE.md': 'See @~/notes.md\n' })).not.toContain('path alias');
  });

  it('says to import the copy, not only to make it', () => {
    expect(fixOf({ 'CLAUDE.md': '@../notes.md\n' })).toContain('into the project and import it from there');
  });

  it('never looks the file up', () => {
    const parent = realTemp({ 'notes.md': '@./gone.md\n', 'app/CLAUDE.md': '@../notes.md\n' });
    expect(findingsAt(path.join(parent, 'app')).map(line)).toEqual(['MEM-07 info CLAUDE.md:1']);
  });
});

describe('MEM-19, an import doctor does not follow', () => {
  it.skipIf(!canSymlink())('is one through a link that leaves the project', () => {
    const root = realTemp({ 'CLAUDE.md': '@docs/a.md\n' });
    symlinkSync(realTemp({ 'a.md': '@./gone.md\n' }), path.join(root, 'docs'));
    expect(findingsAt(root).map(line)).toEqual(['MEM-19 info CLAUDE.md:1']);
  });

  it('is one of a private file', () => {
    const files = {
      'CLAUDE.md': '@.claude/settings.local.json\n',
      '.claude/settings.local.json': '{"a": 1}',
    };
    expect(seen(files)).toEqual(['MEM-19 info CLAUDE.md:1']);
  });

  it.each([
    'secrets.json',
    'config/credentials.yaml',
    'secrets/notes.md',
    'id_rsa',
    '.npmrc',
    'certs/Server.PEM',
  ])('is one of %s, whose name holds secrets, which is never opened', (name) => {
    const { view, opened } = watchedView(realTemp({ 'CLAUDE.md': `@${name}\n`, [name]: '@./gone.md\n' }));
    expect(withoutEstimate(memoryFindings(view)).map(line)).toEqual(['MEM-19 info CLAUDE.md:1']);
    expect(opened).toEqual(['CLAUDE.md']);
  });

  it('is not one of a file that only writes about secrets', () => {
    const files = { 'CLAUDE.md': '@docs/secrets.md\n', 'docs/secrets.md': '@./gone.md\n' };
    expect(seen(files)).toEqual(['MEM-01 error docs/secrets.md:1']);
  });
});
