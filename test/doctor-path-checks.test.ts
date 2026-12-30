import { chmodSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { doctorView } from '../src/cli/doctor-view.js';
import { memoryFindings, findingsAt, findingsIn, line, seen } from './doctor-projects.js';
import { canSymlink, git, realTemp, tempRepo } from './helpers.js';

const TREE = { 'docs/guides/setup.md': '', 'src/lib/utils.ts': '', 'src/cli.ts': '', 'my docs/a b.md': '' };

function about(text: string, more: Record<string, string> = {}): string[] {
  return seen({ ...TREE, 'CLAUDE.md': text, ...more });
}

describe('MEM-14, a path that no longer exists', () => {
  it('is a warning at its line, with the one file of that name', () => {
    const [found] = findingsIn({ ...TREE, 'CLAUDE.md': 'One.\n\nRead `docs/setup.md` first.\n' });
    expect(found && line(found)).toBe('MEM-14 warn CLAUDE.md:3');
    expect(found?.problem).toBe('docs/setup.md no longer exists.');
    expect(found?.fix).toContain('change it to docs/guides/setup.md');
  });

  it.each([
    ['a link', '[setup](docs/setup.md#start)'],
    ['a line number', '`src/gone.ts:42`'],
    ['a line and column', '`src/gone.ts:42:7`'],
    ['a folder', '`src/gone/`'],
    ['a backslash', '`src\\gone.ts`'],
    ['an escaped link', '[a](my%20docs/gone.md)'],
    ['a relative link', '[a](./gone.md)'],
  ])('reads %s', (_name, text) => {
    expect(about(`${text}\n`)).toEqual(['MEM-14 warn CLAUDE.md:1']);
  });

  it.each([
    [
      'paths that are there',
      '`docs/guides/setup.md:3`, `src/lib/`, `src/lib/utils`, [a](my%20docs/a%20b.md#x)',
    ],
    ['globs and placeholders', '`src/**/*.ts` `docs/<topic>.md` `src/{a,b}.ts` `src/$NAME.ts` `docs/...`'],
    ['what is no path here', '`and/or` `application/json` `owner/repo` `/update-map` `~/x/y` `-a/b` `@a/b`'],
    ['addresses', '[a](https://example.com/docs/x.md) [b](mailto:a@b.c/d) `https://a.b/c`'],
    ['more than one word', '`cat docs/gone.md`'],
    ['prose and code blocks', 'See docs/gone.md.\n\n```\ndocs/gone.md\n```'],
    ['what must not be or is not yet there', 'Never add `src/gone.ts`.\n\nCreate `docs/new.md` first.'],
    ['build output', '`dist/cli.js`'],
    ['a bad escape', '[a](nope/%zz.md)'],
    ['the .js name of a .ts file', '`src/cli.js` `src/lib/utils.js` `src/cli.ts(10,5)` `src/cli.ts(3)`'],
    ['a made-up name', '`src/your-file.ts` `src/my_script.py`'],
    ['what is gone, as the sentence says', '`src/old.ts` was deleted.\n\n`src/old.ts` moved to `src/lib/`.'],
    ['a word of the plan on the line above', 'You must never\nadd `src/gone.ts` by hand.'],
    ['examples and what is optional', 'A file, e.g. `src/foo.ts`.\n\nRead `src/x.ts` if it exists.'],
    ['what must never be read', 'You must never read `src/gone.ts`.\n\nNever read `src/x.ts`.'],
  ])('says nothing of %s', (_name, text) => {
    expect(about(`${text}\n`, { 'dist/a.js': '' })).toEqual([]);
  });

  it.each([
    'There is no `src/old.ts` here.',
    'It doesn’t need `src/old.ts`.',
    'The file `src/gone.ts`\ndoes not exist yet.',
    'Read `src/gone.ts`, do not guess.',
    'Never change a type before you read `src/gone.ts`.',
  ])('is only information in a sentence that may be about its absence: %s', (text) => {
    expect(about(`${text}\n`)).toEqual([expect.stringMatching(/^MEM-14 info /)]);
  });

  it.each([
    'Read `src/gone.ts`; it will explain the types.',
    'Read `src/gone.ts` after you remove a file.',
    'Avoid mistakes: read `src/gone.ts`.',
    'After you delete a file, always read [the notes](src/gone.ts).',
    'Copy `docs/adr/0000-template.md` for a decision.',
    'Name migrations like `src/20240101_init.sql`.',
    'Rename `src/old.ts` to `src/cli.ts`.',
  ])('is only information in a sentence that asks for it, or names an example: %s', (text) => {
    expect(about(`${text}\n`)).toEqual([expect.stringMatching(/^MEM-14 info /)]);
  });

  it.each([
    'Before you delete anything, read `src/gone.ts`.',
    'Do not start until you have read `src/gone.ts`.',
    'Do not edit types without `src/gone.ts`.',
    'You cannot merge unless `src/gone.ts` is right.',
    'Do not forget `src/gone.ts`.',
    'Don’t skip `src/gone.ts`.',
  ])('is a warning in a sentence that asks for it with a negation: %s', (text) => {
    expect(about(`${text}\n`)).toEqual(['MEM-14 warn CLAUDE.md:1']);
  });

  it.each([
    ['another sentence', 'This is not a library. Read `src/gone.ts` first. Do not guess.'],
    ['another item', '- Do not guess\n- Read `src/gone.ts`\n- No `any`'],
    ['another paragraph', 'Do not guess\n\nRead `src/gone.ts`\n\nThere is no docs folder'],
    ['the path itself', 'Read `src/no/not/create-gone.ts`'],
    ['a table row above', '| a | b |\n| - | - |\n| do not | guess |\n| read | `src/gone.ts` |'],
  ])('still reports a path when a word such as not is in %s', (_name, text) => {
    expect(about(`${text}\n`)).toEqual([expect.stringMatching(/^MEM-14 warn /)]);
  });

  it('is only information for a name that may be a branch or a route', () => {
    expect(about('`docs/fix-typo`\n')).toEqual(['MEM-14 info CLAUDE.md:1']);
    expect(about('`docs/fix-typo/`\n')).toEqual(['MEM-14 warn CLAUDE.md:1']);
  });

  it('writes the address of a link from the folder of its file', () => {
    const fixOf = (text: string): string | undefined =>
      findingsIn({ ...TREE, '.claude/rules/r.md': `${text}\n` })[0]?.fix;
    expect(fixOf('[a](../../docs/setup.md)')).toContain('change it to ../../docs/guides/setup.md');
    expect(fixOf('[a](../../docs/a%20b.md)')).toContain('change it to ../../my%20docs/a%20b.md');
    expect(fixOf('[a](../../src/CLI.ts)')).toBe('write ../../src/cli.ts.');
    expect(fixOf('`docs/setup.md`')).toContain('change it to docs/guides/setup.md');
  });

  it('says nothing of a path that is there from the root of the larger repository', () => {
    const repo = tempRepo({
      'docs/AGENTS.md': '',
      'scripts/gen.py': '',
      'pkg/CLAUDE.md': '`docs/AGENTS.md` `docs/gone.md`\n\n`python scripts/gen.py`\n',
      'pkg/docs/a.md': '',
      'pkg/AGENTS.md': '',
    });
    const found = findingsAt(path.join(repo, 'pkg')).filter(({ id }) => /^MEM-1[47]$/.test(id));
    expect(found.map(({ problem }) => problem)).toEqual(['docs/gone.md no longer exists.']);
  });

  it('looks from the folder of the file and from the root', () => {
    const files = { ...TREE, 'CLAUDE.md': '@docs/a.md\n', 'docs/a.md': '`guides/setup.md` `src/cli.ts`\n' };
    expect(seen(files)).toEqual([]);
  });

  it('is only information in an imported document, and for a path under another folder', () => {
    expect(about('@docs/a.md\n', { 'docs/a.md': '`src/gone.ts`\n' })).toEqual(['MEM-14 info docs/a.md:1']);
    expect(about('`src/a.ts`\n', { 'packages/app/src/a.ts': '' })).toEqual(['MEM-14 info CLAUDE.md:1']);
  });

  it('says nothing of a path under another folder that the line names, as its advice asks', () => {
    const files = { 'packages/app/src/a.ts': '' };
    const text = (folder: string): string => `Put it in \`src/a.ts\`, then build from ${folder}.\n`;
    for (const folder of ['`packages/app/`', 'packages/app', '`./packages/app/`', '`cd packages/app`']) {
      expect(about(text(folder), files), folder).toEqual([]);
    }
    for (const folder of ['`packages/`', '`my-packages/app/`', 'the app\n\nin `packages/app/`']) {
      expect(about(text(folder), files), folder).toEqual(['MEM-14 info CLAUDE.md:1']);
    }
  });

  it('finds the folder a line names among several, for a folder too, and only in code without a slash', () => {
    const files = { 'a/src/x/i.ts': '', 'b/src/x/i.ts': '', 'c/src/x/i.ts': '' };
    for (const folder of ['a', 'b', 'c']) {
      expect(about(`Edit \`src/x/i.ts\` in \`${folder}\`.\n`, files), folder).toEqual([]);
      expect(about(`Edit \`src/x/\` in ${folder}/.\n`, files), folder).toEqual([]);
    }
    expect(about('Edit `src/x/i.ts` in c or b.\n', files)).toEqual(['MEM-14 info CLAUDE.md:1']);
  });

  it('still reports a link that leads nowhere, whatever folder the line names, and says where to point it', () => {
    const files = { 'packages/app/src/a.ts': '', 'src/b.ts': '' };
    const link = 'See [a](src/a.ts), all in `packages/app/`.\n';
    expect(about(link, files)).toEqual(['MEM-14 info CLAUDE.md:1']);
    const [found] = findingsAt(realTemp({ ...files, 'CLAUDE.md': link }));
    expect(found?.fix).toBe('point the link at packages/app/src/a.ts.');
    const misspelled = { 'packages/app/src/B.ts': '', 'src/b.ts': '' };
    expect(about('See [b](src/B.ts), all in `packages/app/`.\n', misspelled)).toEqual([
      'MEM-14 warn CLAUDE.md:1',
    ]);
  });

  it('says nothing of an ignored path, and is information where git cannot say', () => {
    const files = { ...TREE, '.gitignore': 'src/state/\n', 'CLAUDE.md': '`src/state/a.json` `src/state`\n' };
    const repo = tempRepo(files);
    expect(findingsAt(repo)).toEqual([]);
    git(repo, 'config', 'filter.x.clean', 'cat');
    expect(findingsAt(repo).map(({ id, severity }) => `${id} ${severity}`)).toEqual([
      'MEM-19 info',
      'MEM-14 info',
      'MEM-14 info',
    ]);
  });

  it('is only information when the walk stopped at its cap', () => {
    const root = realTemp({ ...TREE, 'CLAUDE.md': '`src/gone.ts`\n' });
    const found = memoryFindings(doctorView(root, realTemp(), 2)).filter(({ id }) => id === 'MEM-14');
    expect(found.map(line)).toEqual(['MEM-14 info CLAUDE.md:1']);
  });

  it('tells a path in another letter case from a missing one', () => {
    const [found] = findingsIn({ ...TREE, 'CLAUDE.md': '`src/CLI.ts`\n' });
    expect(found?.problem).toContain('is spelled src/cli.ts on disk');
  });

  it.skipIf(!canSymlink())('says so when a link on the way leaves the project', () => {
    const root = realTemp({ ...TREE, 'CLAUDE.md': '`src/out/a.ts`\n' });
    symlinkSync(realTemp({ 'a.ts': '' }), path.join(root, 'src/out'));
    expect(findingsAt(root).map(line)).toEqual(['MEM-19 info CLAUDE.md:1']);
  });

  it('prints a hostile path escaped and cut, and a secret one never', () => {
    const token = `ghp_${'a1B2'.repeat(10)}`;
    const text = `\`src/a\u001bc.ts\`\n\n\`src/${token}.ts\`\n\n\`src/${'x'.repeat(3_000)}.ts\`\n`;
    const found = findingsIn({ ...TREE, 'CLAUDE.md': text });
    const printed = JSON.stringify(found);
    expect(found).toHaveLength(3);
    expect(found[0]?.problem).toMatch(/^src\/a.+c\.ts no longer exists\.$/);
    expect(found.map(({ problem }) => problem).join('')).not.toContain('\u001b');
    expect(printed).not.toContain(token);
    expect(printed.length).toBeLessThan(4_000);
  });

  it('ends on 10,000 missing paths', () => {
    const many = Array.from({ length: 10_000 }, (_, index) => `\`src/g${String(index)}.ts\``);
    expect(about(`${many.join('\n\n')}\n`)).toHaveLength(10_001);
  });
});

describe('MEM-15, a rule scoped only to folders that do not exist', () => {
  const rule = (paths: string): string[] =>
    about('x\n', { '.claude/rules/r.md': `---\nname: r\n${paths}\n---\nRule.\n` });

  it.each([
    ['a string', 'paths: "services/api/**/*.ts"'],
    ['a list', 'paths:\n  - services/api/**\n  - "old/*.ts" # gone'],
    ['a flow list', 'paths: ["services/**", old/a.ts]'],
    ['commas', 'paths: services/**, old/**'],
    ['a folder in one that exists', 'paths: src/gone/**'],
  ])('is information for %s', (_name, paths) => {
    expect(rule(paths)).toEqual(['MEM-15 info .claude/rules/r.md:3']);
  });

  it.each([
    ['one glob that can match', 'paths: ["services/**", "src/**"]'],
    ['a glob without a folder', 'paths: "**/*.ts"'],
    ['braces around the folder', 'paths: "{services,old}/**"'],
    ['braces with a comma at the end', 'paths: "services/*.{ts,tsx}"'],
    ['a form it does not read', 'paths: |\n  services/**'],
    ['no paths', 'title: services/**'],
    ['a glob from ./', 'paths: "./gone/**"'],
    ['a glob from /', 'paths: "/gone/**"'],
    ['a glob from ..', 'paths: "../gone/**"'],
    ['a glob with an open quote', "paths: 'gone/**"],
  ])('says nothing for %s', (_name, paths) => {
    expect(rule(paths)).toEqual([]);
  });
});

it('reads nothing into a folder that no one can list', () => {
  const root = realTemp({ ...TREE, 'CLAUDE.md': '`src/gone.ts`\n', 'closed/a.ts': '' });
  writeFileSync(path.join(root, 'closed/b.ts'), '');
  chmodSync(path.join(root, 'closed'), 0);
  const found = findingsAt(root).map(line);
  chmodSync(path.join(root, 'closed'), 0o755);
  expect(found).toEqual([
    process.platform === 'win32' ? 'MEM-14 warn CLAUDE.md:1' : 'MEM-14 info CLAUDE.md:1',
  ]);
});
