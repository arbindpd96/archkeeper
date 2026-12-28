import { chmodSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { doctorView } from '../src/cli/doctor-view.js';
import { memoryFindings } from '../src/core/doctor/memory-checks.js';
import { findingsAt, findingsIn, line, seen } from './doctor-projects.js';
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
  ])('says nothing of %s', (_name, text) => {
    expect(about(`${text}\n`, { 'dist/a.js': '' })).toEqual([]);
  });

  it('looks from the folder of the file and from the root', () => {
    const files = { ...TREE, 'CLAUDE.md': '@docs/a.md\n', 'docs/a.md': '`guides/setup.md` `src/cli.ts`\n' };
    expect(seen(files)).toEqual([]);
  });

  it('is only information in an imported document, and for a path under another folder', () => {
    expect(about('@docs/a.md\n', { 'docs/a.md': '`src/gone.ts`\n' })).toEqual(['MEM-14 info docs/a.md:1']);
    expect(about('`src/a.ts`\n', { 'packages/app/src/a.ts': '' })).toEqual(['MEM-14 info CLAUDE.md:1']);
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
    const text = `\`src/a\u001b[2J.ts\`\n\n\`src/${token}.ts\`\n\n\`src/${'x'.repeat(3_000)}.ts\`\n`;
    const printed = JSON.stringify(findingsIn({ ...TREE, 'CLAUDE.md': text }));
    expect(printed).not.toContain(token);
    expect(printed).not.toContain('\\u001b[2J.ts no');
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
