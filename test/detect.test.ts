import { existsSync, readdirSync, readFileSync, realpathSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { projectView } from '../src/cli/project-view.js';
import { BRAND } from '../src/core/brand.js';
import { detectStack } from '../src/core/detect.js';
import { type ProjectView, type StackProfile, stackSummary } from '../src/core/stack-profile.js';
import { unsafeValue } from '../src/core/template.js';
import { canSymlink, git, REPO_ROOT, tempDir, tempRepo, writeFiles } from './helpers.js';
import { timeLimit } from './time-limit.js';

const FIXTURES = path.join(REPO_ROOT, 'test/fixtures/detect');
const NAMES = readdirSync(FIXTURES).sort();
const REQUIRED = [
  'empty',
  'ts-npm',
  'ts-pnpm',
  'js-yarn',
  'next',
  'biome-only',
  'py-uv',
  'py-poetry',
  'py-requirements',
  'py-ruff-groups',
  'django',
  'mixed',
];

// An empty project cannot be committed as a folder, so a fixture without project/ is an empty project.
function projectOf(name: string): string {
  const project = path.join(FIXTURES, name, 'project');
  return realpathSync.native(existsSync(project) ? project : tempDir());
}

function expectedOf(name: string): StackProfile {
  return JSON.parse(readFileSync(path.join(FIXTURES, name, 'expected.json'), 'utf8')) as StackProfile;
}

/** The whole fixture read into memory first, so the timing below measures detection alone. */
function memoryView(root: string): ProjectView {
  const view = projectView(root);
  const lists = new Map<string, readonly string[]>();
  const files = new Map<string, string | undefined>();
  const visit = (folder: string): void => {
    const names = view.list(folder);
    lists.set(folder, names);
    for (const name of names) {
      const child = folder === '' ? name : `${folder}/${name}`;
      files.set(child, view.read(child));
      visit(child);
    }
  };
  visit('');
  return { list: (folder) => lists.get(folder) ?? [], read: (file) => files.get(file) };
}

describe('detectStack', () => {
  it('has a fixture for every case #25 lists, each with an expected.json', () => {
    expect(NAMES).toEqual(expect.arrayContaining(REQUIRED));
    for (const name of NAMES) expect(existsSync(path.join(FIXTURES, name, 'expected.json')), name).toBe(true);
  });

  it.each(NAMES)('reports what %s/expected.json says', (name) => {
    const { list, read } = projectView(projectOf(name));
    expect(detectStack({ list, read })).toEqual(expectedOf(name));
  });

  it.each(NAMES)('detects %s in under 100 ms', (name) => {
    const view = memoryView(projectOf(name));
    detectStack(view);
    const start = performance.now();
    detectStack(view);
    expect(performance.now() - start).toBeLessThan(timeLimit(100));
  });

  it.each(NAMES)('gives %s commands that are safe template values', (name) => {
    const lines = expectedOf(name).commands.map((command) => command.command);
    expect(unsafeValue({ commands: lines }, BRAND)).toBeUndefined();
  });

  it('builds commands from fixed script names, never from the script text', () => {
    const dir = tempDir();
    writeFiles(dir, {
      'package.json': JSON.stringify({
        scripts: { test: 'vitest\n@~/.ssh/id_rsa', 'lint`; rm -rf /': 'x', typecheck: '<!-- a:end b -->' },
      }),
    });
    const { commands } = detectStack(projectView(realpathSync.native(dir)));
    expect(commands.map((command) => command.command)).toEqual(['npm run test', 'npm run typecheck']);
  });

  function detectIn(files: Record<string, string>): StackProfile {
    const dir = tempDir();
    writeFiles(dir, files);
    return detectStack(projectView(realpathSync.native(dir)));
  }

  it("leaves out npm init's placeholder test script, which only fails", () => {
    const scripts = { test: 'echo "Error: no test specified" && exit 1', build: 'tsc' };
    const commands = detectIn({ 'package.json': JSON.stringify({ scripts }) }).commands;
    expect(commands.map((command) => command.command)).toEqual(['npm run build']);
  });

  const testCommandOf = (script: string): unknown =>
    detectIn({ 'package.json': JSON.stringify({ scripts: { test: script } }) }).commands.find(
      (command) => command.purpose === 'test',
    );

  it.each([
    'jest --watch',
    'jest --watchAll',
    'vitest --watch=true',
    'react-scripts test',
    'react-scripts test --env=jsdom',
    'ng test',
    'npx ng test --code-coverage',
  ])('marks a test script that starts a watcher, %j, which never exits on its own', (script) => {
    expect(testCommandOf(script)).toEqual({
      stack: 'ts',
      purpose: 'test',
      command: 'npm run test',
      watches: true,
    });
  });

  it.each([
    'vitest run',
    'jest',
    'jest --watchman',
    'jest --watchPathIgnorePatterns=dist',
    'jest --watch=false',
    'react-scripts test --watchAll=false',
    'ng test --watch=false',
    'ng test --no-watch',
    'npm run lint && turbo run test',
  ])('leaves a test script that exits on its own, %j, unmarked', (script) => {
    expect(testCommandOf(script)).toEqual({ stack: 'ts', purpose: 'test', command: 'npm run test' });
  });

  it.each(['.pnp.cjs', '.pnp.js'])(
    "marks a project whose root holds Yarn Plug'n'Play's loader, %s, which installs no node_modules",
    (loader) => {
      expect(detectIn({ 'package.json': '{}', [loader]: '' }).pnp).toBe(true);
    },
  );

  it("says nothing of Plug'n'Play in a project without its loader", () => {
    expect(detectIn({ 'package.json': '{}', 'yarn.lock': '' })).not.toHaveProperty('pnp');
  });

  it('formats with black when a project has both black and ruff, which it then uses to lint', () => {
    const pyproject = '[tool.black]\nline-length = 100\n\n[tool.ruff]\nselect = ["E"]\n';
    const commands = detectIn({ 'pyproject.toml': pyproject }).commands.map((command) => command.command);
    expect(commands).toEqual(['ruff check .', 'black .']);
  });

  it('reports a CLAUDE.md kept in .claude/ as an existing CLAUDE.md', () => {
    expect(detectIn({ '.claude/CLAUDE.md': '# Notes\n' }).claude.claudeMd).toBe(true);
  });

  it("uses the workspace root's manager for a package with no lockfile of its own, as detect() does", () => {
    const repo = tempRepo({
      'package.json': JSON.stringify({ private: true, workspaces: ['packages/*'] }),
      'yarn.lock': '',
      'packages/web/package.json': JSON.stringify({ scripts: { test: 'vitest' } }),
    });
    const profile = detectStack(projectView(realpathSync.native(path.join(repo, 'packages/web'))));
    expect(profile.packageManager).toBe('yarn');
    expect(profile.commands.map((command) => command.command)).toEqual(['yarn run test']);
  });

  it('looks for the manager no higher than the root of the repository that holds the project', () => {
    const outside = tempDir();
    writeFiles(outside, { 'pnpm-lock.yaml': '', 'repo/packages/web/package.json': '{}' });
    git(path.join(outside, 'repo'), 'init', '-q');
    const web = realpathSync.native(path.join(outside, 'repo/packages/web'));
    expect(detectStack(projectView(web)).packageManager).toBe('npm');
  });

  it('takes rush.json before the manager package.json names, as detect() does', () => {
    const manifest = JSON.stringify({ packageManager: 'yarn@4.0.0' });
    expect(detectIn({ 'package.json': manifest, 'rush.json': '{}' }).packageManager).toBe('pnpm');
  });

  it('reads a monorepo root only, reporting the workspace flag', () => {
    const profile = detectStack(projectView(projectOf('monorepo')));
    expect(profile.monorepo).toBe(true);
    expect(profile.tools.testRunners).toEqual([]);
  });

  it('turns a malformed pyproject.toml into a warning and keeps the rest of the profile', () => {
    const profile = detectStack(projectView(projectOf('malformed-toml')));
    expect(profile.warnings).toEqual([expect.objectContaining({ file: 'pyproject.toml' })]);
    expect(profile.tools.testRunners).toEqual(['pytest']);
  });

  it.skipIf(!canSymlink())(
    'lists a .claude folder linked elsewhere, as in a dotfiles setup, as empty',
    () => {
      const dir = tempDir();
      const dotfiles = tempDir();
      writeFiles(dotfiles, { 'settings.json': '{}\n' });
      symlinkSync(dotfiles, path.join(dir, '.claude'), 'dir');
      expect(detectStack(projectView(realpathSync.native(dir))).claude.settings).toBe(false);
    },
  );

  it.skipIf(!canSymlink())('never reads through a symlink', () => {
    const dir = tempDir();
    const outside = tempDir();
    writeFiles(outside, { 'package.json': JSON.stringify({ scripts: { test: 'x' } }) });
    symlinkSync(path.join(outside, 'package.json'), path.join(dir, 'package.json'));
    expect(detectStack(projectView(realpathSync.native(dir))).stack).toEqual([]);
  });
});

describe('stackSummary', () => {
  it.each([
    ['mixed', 'TypeScript and Python (npm, uv)'],
    ['js-yarn', 'JavaScript (yarn)'],
    ['py-requirements', 'Python (pip)'],
    ['empty', ''],
  ])('sums up the %s fixture as %j, as init and the architecture map print it', (name, summary) => {
    expect(stackSummary(expectedOf(name))).toBe(summary);
  });
});
