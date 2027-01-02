import { namedCommands } from '../src/core/command-table.js';
import { detectStack } from '../src/core/detect.js';
import type { ProjectView } from '../src/core/stack-profile.js';

/** A made-up project root, by file, and what the setup may run there without being asked. */
export interface Root {
  readonly name: string;
  readonly files: Readonly<Record<string, string>>;
  /** What relaxed may allow there. */
  readonly checks?: readonly string[];
  /** What setup proposes to run before Claude stops. */
  readonly stop?: readonly string[];
  /** What format-on-edit runs there. */
  readonly tools?: { readonly formatters: readonly string[]; readonly linters: readonly string[] };
}

/** A view of files held in memory, which lists the folders in them too. */
export function viewOf(files: Readonly<Record<string, string>>): ProjectView {
  return {
    list: (folder) => {
      const start = folder === '' ? '' : `${folder}/`;
      const below = Object.keys(files).filter((file) => file.startsWith(start));
      return [...new Set(below.map((file) => file.slice(start.length).split('/')[0] ?? ''))].sort();
    },
    read: (file) => files[file],
  };
}

/** The commands the setup names in a project of these files. */
export function named(files: Readonly<Record<string, string>>): string[] {
  const view = viewOf(files);
  const profile = detectStack(view);
  return namedCommands(profile, profile.stack, view).map(({ command }) => command);
}

/** A package.json with these scripts and packages. */
export function packageJson(scripts: readonly string[], more: object = {}): string {
  return JSON.stringify({ scripts: Object.fromEntries(scripts.map((name) => [name, 'true'])), ...more });
}

/** A pyproject.toml whose dev group has these packages, with more text below. */
export function pyproject(packages: readonly string[], more = ''): string {
  return `[dependency-groups]\ndev = ${JSON.stringify(packages)}\n${more}`;
}

const RUFF = { formatters: ['ruff'], linters: ['ruff'] };
const RUFF_LINT = { formatters: [], linters: ['ruff'] };
const MAKEFILE = 'build:\n\tx\ntest: build\n\tx\nlint:\n\tx\nfmt:\n\tx\n';

/** One root for each kind of project whose commands the setup names, with what it may run as it was before. */
export const ROOTS: readonly Root[] = [
  {
    name: 'Go',
    files: { 'go.mod': 'module x\n', Makefile: MAKEFILE, '.golangci.yml': '' },
    tools: { formatters: ['gofmt'], linters: [] },
  },
  {
    name: 'Rust',
    files: { 'Cargo.toml': '[lints.clippy]\n', 'rustfmt.toml': '', justfile: 'test:\n  x\n' },
  },
  { name: 'Java', files: { mvnw: '', 'pom.xml': '', gradlew: '', 'build.gradle': '' } },
  { name: '.NET', files: { 'App.sln': '' } },
  { name: 'Zig', files: { 'build.zig': 'b.step("test", "x");' } },
  { name: 'Ruby', files: { Gemfile: '', '.rspec': '', '.rubocop.yml': '' } },
  { name: 'PHP', files: { 'composer.json': packageJson(['test', 'lint']) } },
  { name: 'a Taskfile', files: { 'Taskfile.yml': 'tasks:\n  test:\n    cmd: x\n' } },
  {
    name: 'JavaScript with other script names and a Makefile',
    files: { 'package.json': packageJson(['test', 'eslint', 'check:lint', 'prettify']), Makefile: MAKEFILE },
    checks: ['npm run test'],
    stop: ['npm', 'run', 'test'],
  },
  {
    name: 'JavaScript whose Makefile alone tests',
    files: { 'package.json': packageJson(['build']), Makefile: MAKEFILE },
    checks: ['npm run build'],
  },
  {
    name: 'Rust with a package.json for the format',
    files: { 'Cargo.toml': '', 'package.json': packageJson(['format']), justfile: 'format:\n  x\n' },
  },
  {
    name: 'Rust with a pyproject.toml for packing',
    files: { 'Cargo.toml': '', 'pyproject.toml': pyproject(['ruff', 'black']) },
    checks: ['ruff check .'],
    tools: RUFF_LINT,
  },
  {
    name: 'Rust and Python, both tested',
    files: { 'Cargo.toml': '', 'pyproject.toml': pyproject(['pytest', 'mypy']) },
    checks: ['pytest', 'mypy .'],
    stop: ['pytest'],
  },
  {
    name: 'Python that builds, with uv',
    files: { 'pyproject.toml': pyproject(['pytest', 'ruff'], '[build-system]\n'), 'uv.lock': '' },
    stop: ['pytest'],
    tools: RUFF,
  },
  {
    name: 'Python that ruff formats, with black beside it',
    files: { 'pyproject.toml': pyproject(['black', 'ruff'], '[tool.ruff.format]\n') },
    checks: ['ruff check .'],
    tools: RUFF_LINT,
  },
  {
    name: 'a workspace whose packages have the tools',
    files: {
      'package.json': packageJson(['test'], { workspaces: ['packages/*'] }),
      'packages/web/package.json': packageJson(['lint'], {
        dependencies: { react: '19.0.0' },
        devDependencies: { eslint: '9.0.0', prettier: '3.0.0', vitest: '4.0.0' },
      }),
    },
    checks: ['npm run test'],
    stop: ['npm', 'run', 'test'],
  },
];
