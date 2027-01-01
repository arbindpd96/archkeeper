import { existsSync, readdirSync, symlinkSync, truncateSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findingsAt, findingsIn, line, seen } from './doctor-projects.js';
import { canSymlink, fakeBin, realTemp, stubEnv, tempRepo } from './helpers.js';

const MANIFEST = JSON.stringify({
  scripts: { build: 'x', 'check-types': 'tsc', test: 'echo "Error: no test specified" && exit 1' },
});
const PROJECT = { 'package.json': MANIFEST, 'scripts/a.mjs': '', 'tools/setup-db.sh': '' };

function about(text: string, more: Record<string, string> = {}): string[] {
  return seen({ ...PROJECT, 'CLAUDE.md': text, ...more });
}

describe('MEM-16, a package script that does not exist', () => {
  it('is a warning at its line, with the closest script', () => {
    const [found] = findingsIn({ ...PROJECT, 'CLAUDE.md': 'Then:\n\n- run `npm run typecheck` once\n' });
    expect(found && line(found)).toBe('MEM-16 warn CLAUDE.md:3');
    expect(found?.problem).toBe('`npm run typecheck` names a script that package.json does not have.');
    expect(found?.fix).toContain('`npm run check-types`');
  });

  it.each([
    ['npm run-script', '`npm run-script lint`'],
    ['pnpm run', '`pnpm run lint`'],
    ['a silent run', '`npm run --silent lint -- --fix`'],
    ["npm's placeholder", '`npm test`'],
    ['npm start', '`npm start`'],
    ['a line of plain text', 'npm run lint'],
    ['a prompt', '```console\n$ npm run lint\n```'],
    ['a later command', '`npm run build && CI=1 npm run lint`'],
    ['a quoted block', '> ```sh\n> npm run lint\n> ```'],
    ['a block with a title', '```bash title="x"\nnpm run lint\n```'],
    ['a block without a language', '```\nnpm run lint\n```'],
    ['a line after another sentence', 'Do not guess. Run `npm run lint`. It is not slow.'],
  ])('reads %s', (_name, text) => {
    const at = text.includes('```') ? 2 : 1;
    expect(about(`${text}\n`)).toEqual([`MEM-16 warn CLAUDE.md:${String(at)}`]);
  });

  it.each([
    ['scripts that are there', '`npm run build` `pnpm run check-types`'],
    ['another folder', '`npm run lint -w app` `npm run lint --prefix app` `pnpm --filter app run lint`'],
    ['what follows a cd', '```sh\ncd app\nnpm run lint\n```\n\n`cd app && npm run lint`'],
    ['a sentence', 'npm test runs everything, and npm run lint does not.'],
    ['placeholders', '`npm run <script>` `npm run $NAME` `npm run [name]`'],
    ['other short forms', '`yarn run lint` `bun run lint` `pnpm lint` `npm run env` `npm run`'],
    ['what must not be run', 'Never use `npm run lint`.'],
    ['code that is no shell', '```json\nnpm run lint\n```'],
    ['a comment', '```sh\n# npm run lint\n```'],
    ...['go', 'dockerfile', 'text', 'makefile', 'shellcheck'].map((lang) => [
      `a ${lang} block`,
      `\`\`\`${lang}\nnpm run lint\n\`\`\``,
    ]),
  ])('says nothing of %s', (_name, text) => {
    expect(about(`${text}\n`)).toEqual([]);
  });

  it.each([
    'Do not use `npm run lint`.',
    'There is no `npm start` here.',
    'Please don’t\nrun `npm run lint`.',
    'Use `npm run lint`, not yarn.',
    'Run `npm run lint` with no arguments.',
  ])('is only information in a sentence with a negation: %s', (text) => {
    expect(about(`${text}\n`)).toEqual([expect.stringMatching(/^MEM-16 info /)]);
  });

  it.each([
    'Do not commit before `npm run lint` passes.',
    'You cannot merge until `npm run lint` passes.',
    'Do not forget to run `npm run lint`.',
    'Do not skip `npm run lint`.',
    'Don’t push without running `npm run lint`.',
  ])('is a warning in a sentence that asks for it with a negation: %s', (text) => {
    expect(about(`${text}\n`)).toEqual(['MEM-16 warn CLAUDE.md:1']);
  });

  it('says nothing without a package.json, or of npm start where there is a server.js', () => {
    expect(seen({ 'CLAUDE.md': '`npm run lint`\n' })).toEqual([]);
    expect(about('`npm start`\n', { 'server.js': '' })).toEqual([]);
  });

  it('is information, naming the folder, when another package has the script', () => {
    const files = { ...PROJECT, 'app/package.json': '{ "scripts": { "lint": "x" } }' };
    const [found] = findingsIn({ ...files, 'CLAUDE.md': '`npm run lint`\n' });
    expect(found?.severity).toBe('info');
    expect(found?.fix).toContain('app/package.json');
  });

  it('is information when a package.json elsewhere cannot be read, or lies above the project', () => {
    expect(about('`npm run lint`\n', { 'app/package.json': '{' })).toEqual(['MEM-16 info CLAUDE.md:1']);
    const repo = tempRepo({
      'package.json': '{}',
      'pkg/package.json': '{}',
      'pkg/CLAUDE.md': '`npm test`\n',
    });
    expect(findingsAt(path.join(repo, 'pkg')).map(line)).toEqual(['MEM-16 info CLAUDE.md:1']);
  });

  it('never prints a script name that looks like a secret', () => {
    const [found] = findingsIn({ ...PROJECT, 'CLAUDE.md': `\`npm run ghp_${'a1B2'.repeat(10)}\`\n` });
    expect(found?.fix).toBe('add that script to package.json.');
    expect(JSON.stringify(found)).not.toContain('a1B2');
  });

  it('is information in a workspace and in an imported document', () => {
    expect(about('`npm run lint`\n', { 'pnpm-workspace.yaml': '' })).toEqual(['MEM-16 info CLAUDE.md:1']);
    expect(about('@docs/a.md\n', { 'docs/a.md': '`npm run lint`\n' })).toEqual(['MEM-16 info docs/a.md:1']);
  });

  it('says it could not check when package.json is broken or too large, never that it is absent', () => {
    expect(about('`npm run lint`\n', { 'package.json': '{' })).toEqual(['MEM-19 info CLAUDE.md:1']);
    const root = realTemp({ ...PROJECT, 'CLAUDE.md': '`npm run lint`\n' });
    truncateSync(path.join(root, 'package.json'), 4_194_305);
    expect(findingsAt(root).map(line)).toEqual(['MEM-19 info CLAUDE.md:1']);
  });
});

describe('MEM-17, a script file that does not exist', () => {
  it('is a warning at its line, with the one file of that name', () => {
    const [found, more] = findingsIn({ ...PROJECT, 'CLAUDE.md': '`./scripts/setup-db.sh`\n' });
    expect(found && line(found)).toBe('MEM-17 warn CLAUDE.md:1');
    expect(found?.fix).toContain('./tools/setup-db.sh');
    expect(more).toBeUndefined();
  });

  it.each([
    'bash gone.sh',
    'sh scripts/gone.sh now',
    'node scripts/gone.mjs --flag',
    'python manage.py migrate',
    'python3 tools/gone.py',
    'uv run tools/gone.py',
    'npx tsx scripts/gone.ts',
    './gradlew build',
    'node scripts/build',
  ])('reads %s', (command) => {
    expect(about(`\`\`\`sh\n${command}\n\`\`\`\n`)).toEqual(['MEM-17 warn CLAUDE.md:2']);
  });

  it.each([
    'node scripts/a.mjs',
    'bash /opt/gone.sh',
    'bash ~/gone.sh',
    'bash $DIR/gone.sh',
    'python -m pytest tests/gone.py',
    'node -e gone.js',
    'node server',
    'uv run pytest',
    'node dist/cli.js',
    'cd app && ./gone.sh',
    'bash <script>.sh',
    'node scripts/a',
    'python your_script.py',
    'go build -o bin/app . && ./app',
    'node build/gen.js',
  ])('says nothing of %s', (command) => {
    expect(about(`\`${command}\`\n`)).toEqual([]);
  });

  it('is information, naming the folder, when the path is there under another one', () => {
    const [found] = findingsIn({
      ...PROJECT,
      'backend/manage.py': '',
      'CLAUDE.md': '## Backend\n\n`python manage.py migrate`\n',
    });
    expect(found).toMatchObject({ id: 'MEM-17', severity: 'info', line: 3 });
    expect(found?.fix).toContain('backend/');
  });

  it('is the only finding of its path on a line, beside those of other paths', () => {
    const text = (more: string): string => `Run \`node scripts/gone.mjs\`, see ${more}.\n`;
    expect(about(text('`scripts/gone.mjs`'))).toEqual(['MEM-17 warn CLAUDE.md:1']);
    expect(about(text('`scripts/other.mjs`'))).toEqual([
      'MEM-14 warn CLAUDE.md:1',
      'MEM-17 warn CLAUDE.md:1',
    ]);
    expect(about(`${text('this')}\nRead \`scripts/gone.mjs\`.\n`)).toEqual([
      'MEM-17 warn CLAUDE.md:1',
      'MEM-14 warn CLAUDE.md:3',
    ]);
  });

  it.runIf(canSymlink())('says once on a line that doctor could not check it', () => {
    const text = '`node scripts/out/a.mjs` `scripts/out/b.md`\n\n`scripts/out/b.md`\n';
    const root = realTemp({ ...PROJECT, 'CLAUDE.md': text });
    symlinkSync(realTemp({ 'a.mjs': '', 'b.md': '' }), path.join(root, 'scripts/out'));
    const found = findingsAt(root);
    expect(found.map(line)).toEqual(['MEM-19 info CLAUDE.md:1', 'MEM-19 info CLAUDE.md:3']);
    expect(found[0]?.problem).toContain('scripts/out/a.mjs');
  });

  it('has the keys of a finding in the order a report prints them, and no other', () => {
    const [found] = findingsIn({ ...PROJECT, 'CLAUDE.md': '`node scripts/gone.mjs`\n' });
    const keys = ['id', 'severity', 'problem', 'why', 'fix', 'file', 'line', 'local'];
    expect(Object.keys(found ?? {})).toEqual(keys);
  });

  it('says nothing of a script in an ignored folder', () => {
    const files = { ...PROJECT, '.gitignore': 'tools/gen/\n', 'CLAUDE.md': '`node tools/gen/a.mjs`\n' };
    expect(findingsAt(tempRepo(files))).toEqual([]);
  });

  it.skipIf(process.platform === 'win32')('starts only git, and writes nothing', () => {
    const scripts = { test: 'touch ran', lint: 'touch ran' };
    const root = tempRepo({
      'package.json': JSON.stringify({ scripts }),
      'mark.sh': 'touch ran\n',
      'CLAUDE.md': '`npm test` `npm run lint` `npm run gone` `bash mark.sh` `sh mark.sh` `./mark.sh`\n',
    });
    const log = path.join(realTemp(), 'log');
    const names = ['npm', 'npx', 'pnpm', 'node', 'bash', 'python3'];
    const folders = names.map((name) => fakeBin(name, `#!/bin/sh\necho ${name} >> '${log}'\n`));
    stubEnv('PATH', [...folders, process.env.PATH].join(path.delimiter));
    const before = readdirSync(root, { recursive: true }).sort();
    expect(findingsAt(root).map(line)).toEqual(['MEM-16 warn CLAUDE.md:1']);
    expect(readdirSync(root, { recursive: true }).sort()).toEqual(before);
    expect(existsSync(log)).toBe(false);
  });
});

it('ends on tens of thousands of commands and on one very long line', () => {
  expect(about(`\`\`\`sh\n${'npm run lint\n'.repeat(20_000)}\`\`\`\n`).length).toBeGreaterThan(19_999);
  const long = `npm run ${'a'.repeat(200_000)}\n${'X=1 '.repeat(25_000)}\n`;
  expect(about(`\`\`\`sh\n${long}\`\`\`\n`)).toEqual(['MEM-16 warn CLAUDE.md:2']);
});
