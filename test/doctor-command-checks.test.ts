import { existsSync, truncateSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findingsAt, findingsIn, line, seen } from './doctor-projects.js';
import { realTemp } from './helpers.js';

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
  ])('says nothing of %s', (_name, text) => {
    expect(about(`${text}\n`)).toEqual([]);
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

  it('never runs the script it looks for', () => {
    const root = realTemp({ 'CLAUDE.md': '`bash mark.sh`\n', 'mark.sh': 'touch ran\n' });
    expect(findingsAt(root)).toEqual([]);
    expect(existsSync(path.join(root, 'ran'))).toBe(false);
  });
});

it('ends on tens of thousands of commands and on one very long line', () => {
  expect(about(`\`\`\`sh\n${'npm run lint\n'.repeat(20_000)}\`\`\`\n`).length).toBeGreaterThan(19_999);
  const long = `npm run ${'a'.repeat(200_000)}\n${'X=1 '.repeat(25_000)}\n`;
  expect(about(`\`\`\`sh\n${long}\`\`\`\n`)).toEqual(['MEM-16 warn CLAUDE.md:2']);
});
