import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BRAND } from '../src/core/brand.js';
import { detectedChecks } from '../src/core/check-commands.js';
import { detectStack } from '../src/core/detect.js';
import { packageTest } from '../src/core/package-commands.js';
import { projectValues } from '../src/core/project-values.js';
import { packageJson, viewOf } from './command-roots.js';
import { calmPrograms } from './doctor-install-helpers.js';
import { stubEnv, tempDir, writeFiles } from './helpers.js';
import { runDoctor, runInit } from './init-helpers.js';

type Files = Readonly<Record<string, string>>;

const scripts = (test: string, more: object = {}): string =>
  JSON.stringify({ scripts: { test, ...more }, workspaces: ['packages/*'] });
const ROOT = scripts('vitest run');
const TEST = '{"scripts":{"test":"vitest run"}}';

/** A workspace with these `package.json` texts for two of its three packages. */
const packages = (api: string, web = api): Files => ({
  'packages/api/package.json': api,
  'packages/docs/package.json': packageJson(['build']),
  'packages/web/package.json': web,
});
const THREE = { 'package.json': ROOT, ...packages(TEST) };
const LOCKED = { ...THREE, 'pnpm-lock.yaml': '' };

function commandsOf(files: Files): string[] {
  const view = viewOf(files);
  const profile = detectStack(view);
  const { project } = projectValues(profile, profile.stack, view) as { project: { reference: string[] } };
  return project.reference;
}

const lineOf = (files: Files): string | undefined =>
  commandsOf(files).find((line) => line.includes('<folder>'));

const said = (program: string, count = '2 of 3', folder = 'packages/api'): string =>
  `Test one package with \`${program} <folder> run test\`, such as \`${folder}\` (${count} have a test script).`;

describe('the line that tests one package of a workspace', () => {
  it.each<[string, Files, string]>([
    ['npm', { 'package-lock.json': '{}' }, said('npm --prefix')],
    ['Yarn', { 'yarn.lock': '' }, said('yarn --cwd')],
    [
      'pnpm',
      { 'package.json': TEST, 'pnpm-lock.yaml': '', 'pnpm-workspace.yaml': 'packages:\n  - packages/*\n' },
      said('pnpm -C'),
    ],
    [
      'pnpm that package.json names',
      {
        'package.json': JSON.stringify({ packageManager: 'pnpm@11.0.0', workspaces: ['packages/*'] }),
      },
      said('pnpm -C'),
    ],
  ])('is written for %s', (_name, files, expected) => {
    expect(lineOf({ ...THREE, ...files })).toBe(expected);
  });

  it.each<[string, Files]>([
    ['only one package has tests', { ...LOCKED, ...packages(TEST, '{}') }],
    ['the tests only watch', { ...LOCKED, ...packages('{"scripts":{"test":"x --watch"}}') }],
    ['no manager is named', THREE],
    ['the manager is Bun', { ...THREE, 'bun.lock': '' }],
    ['it is no workspace', { ...LOCKED, 'package.json': TEST }],
    [
      'the list has a pattern we do not follow',
      { ...LOCKED, 'package.json': packageJson(['test'], { workspaces: ['packages/**'] }) },
    ],
    [
      'the folders have another character',
      {
        'package.json': ROOT,
        'pnpm-lock.yaml': '',
        'packages/a b/package.json': TEST,
        'packages/{{x}}/package.json': TEST,
      },
    ],
    ['the packages cannot be read as JSON', { ...LOCKED, ...packages('{') }],
  ])('is left out where %s', (_name, files) => {
    expect(lineOf(files)).toBeUndefined();
  });

  it.each(['', '  ', 'true', 'exit 0', 'echo "No tests"', 'echo none && exit 0'])(
    'does not count a script that tests nothing: %j',
    (test) => {
      expect(lineOf({ ...LOCKED, ...packages(scripts(test)) })).toBeUndefined();
    },
  );

  it('counts a script that only begins with words', () => {
    expect(lineOf({ ...LOCKED, ...packages(scripts('echo go && vitest run')) })).toBe(said('pnpm -C'));
  });

  it('is left out where the tests above are of another language', () => {
    const ruby = { ...LOCKED, Gemfile: '', Rakefile: 'task :test\n', 'package.json': scripts('') };
    const rails = { ...ruby, 'package.json': '{"workspaces":["packages/*"]}' };
    expect(commandsOf(rails).join()).toContain('bundle exec rake test');
    expect(lineOf(rails)).toBeUndefined();
    expect(lineOf({ ...rails, Gemfile: '', Rakefile: '', 'go.mod': '' })).toBeUndefined();
  });

  it.each([
    ['turbo run test', {}],
    ['dotenv -- turbo test', {}],
    ['npx nx run-many -t test', {}],
    ['lage test', {}],
    ['moon run :test', {}],
    ['pnpm run test:all', { 'test:all': 'turbo run test' }],
  ])('is left out where the root builds the packages first: %s', (test, more) => {
    expect(lineOf({ ...LOCKED, 'package.json': scripts(test, more) })).toBeUndefined();
  });

  it('stays where such a program is only named elsewhere', () => {
    const root = scripts('vitest run --no-turbo', { build: 'turbo run build' });
    expect(lineOf({ ...LOCKED, 'package.json': root })).toBe(said('pnpm -C'));
  });

  it('takes no folder that begins with a hyphen', () => {
    const files = { ...LOCKED, 'packages/--version/package.json': TEST };
    expect(lineOf(files)).toBe(said('pnpm -C'));
  });

  it('says "at least" where there may be more than 50 packages', () => {
    const many = Object.fromEntries(
      Array.from({ length: 51 }, (_, index) => [`packages/p${String(index + 10)}/package.json`, TEST]),
    );
    expect(lineOf({ 'package.json': ROOT, 'yarn.lock': '', ...many })).toBe(
      said('yarn --cwd', 'at least 50', 'packages/p10'),
    );
  });

  it('leaves the table as it is, and stands alone where the root has no commands', () => {
    const table = commandsOf({ ...LOCKED, 'package.json': TEST });
    expect(commandsOf(LOCKED)).toEqual([...table, '', said('pnpm -C')]);
    const bare = { ...LOCKED, 'package.json': packageJson([], { workspaces: ['packages/*'] }) };
    expect(commandsOf(bare)).toEqual(['## Commands', '', said('pnpm -C')]);
  });

  it('lets no new command run unasked, and is not written without the JavaScript stack', () => {
    const view = viewOf(LOCKED);
    const profile = detectStack(view);
    expect(packageTest(view)?.command).toBe('pnpm -C <folder> run test');
    expect(detectedChecks(profile, profile.stack)).toEqual(['pnpm run test']);
    expect(JSON.stringify(projectValues(profile, [], view))).not.toContain('<folder>');
  });

  it('is written by setup, allowed by no rule, and nothing check warns of', async () => {
    const dir = tempDir();
    writeFiles(dir, LOCKED);
    // A coding agent that runs these tests has its mark set, and no rule is written there.
    stubEnv('CLAUDECODE', '');
    const ran = await runInit(dir, ['--yes', '--permissions', 'relaxed'], { brand: BRAND });
    expect(ran.code, ran.stderr).toBe(0);
    expect(readFileSync(path.join(dir, 'AGENTS.md'), 'utf8')).toContain(said('pnpm -C'));
    const settings = readFileSync(path.join(dir, '.claude/settings.json'), 'utf8');
    expect(settings).toContain('pnpm run test');
    expect(settings).not.toContain('pnpm -C');
    const { stdout } = await runDoctor(dir, ['--verbose'], { brand: BRAND, programs: calmPrograms() });
    expect(stdout).toContain('AGENTS.md');
    expect(stdout).not.toContain('<folder>');
  });
});
