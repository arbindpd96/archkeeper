import { readFileSync } from 'node:fs';
import path from 'node:path';
import { AGENTS as MANAGERS } from 'package-manager-detector/constants';
import { describe, expect, it } from 'vitest';
import { namedCommands } from '../src/core/command-table.js';
import { SCRIPT_NAMES } from '../src/core/detect-node.js';
import { detectStack } from '../src/core/detect.js';
import type { CommandPurpose, Language } from '../src/core/stack-profile.js';
import { checksIn } from '../src/hooks/runtime/proof/reader.js';
import { packageJson, pyproject, viewOf } from './command-roots.js';
import { REPO_ROOT } from './helpers.js';
import { processorTime, timeLimit } from './time-limit.js';

type Files = Readonly<Record<string, string>>;

const SCRIPTS = packageJson(['build', 'test', 'lint', 'format', 'typecheck']);
/** Each name a script can have that counts, run by each package manager that detection knows. */
const SCRIPT_ROOTS: readonly Files[] = MANAGERS.flatMap((manager) =>
  [...Object.values(SCRIPT_NAMES).flat(), 'eslint', 'check:lint', 'prettier', 'prettify'].map((name) => ({
    'package.json': packageJson([name], { packageManager: `${manager}@1.0.0` }),
  })),
);
const PYTHON = pyproject(['pytest', 'ruff', 'mypy'], '[build-system]\n');
const RAKEFILE = 'Rake::TestTask.new\n';

/** Projects that bring out every command of each language. A new language needs its own here to compile. */
const PROJECTS: Readonly<Record<Language, readonly Files[]>> = {
  typescript: [{ 'package.json': SCRIPTS, 'tsconfig.json': '{}' }],
  javascript: [{ 'package.json': SCRIPTS }, { 'package.json': SCRIPTS, 'rush.json': '{}' }, ...SCRIPT_ROOTS],
  python: [
    { 'pyproject.toml': PYTHON },
    { 'pyproject.toml': PYTHON, 'uv.lock': '' },
    { 'pyproject.toml': PYTHON, 'poetry.lock': '' },
    { 'pyproject.toml': pyproject(['black', 'pyright']) },
    { 'pyproject.toml': PYTHON.replace('dev =', 'test ='), 'uv.lock': '' },
  ],
  rust: [{ 'Cargo.toml': '', 'clippy.toml': '', 'rustfmt.toml': '' }],
  go: [{ 'go.mod': 'module x\n', 'main.go': 'package main\n', '.golangci.yml': '' }],
  dotnet: [
    { 'App.sln': '' },
    { 'Shop.sln': '', 'Web.csproj': '' },
    { 'Shop.sln': '', 'Web.csproj': '', 'global.json': '{"test":{"runner":"Microsoft.Testing.Platform"}}' },
  ],
  java: [
    { 'pom.xml': '' },
    { 'pom.xml': '', mvnw: '' },
    { 'build.gradle': '' },
    { 'build.gradle': '', gradlew: '' },
  ],
  zig: [{ 'build.zig': 'b.step("test", "x");' }],
  ruby: [
    { Gemfile: "gem 'rubocop'\n", '.rspec': '', '.rubocop.yml': '' },
    { Gemfile: '', Rakefile: RAKEFILE },
  ],
  php: [{ 'composer.json': SCRIPTS }],
};
const RUNNER_FILES: readonly Files[] = [
  { justfile: 'build:\n  x\ntest:\n  x\nlint:\n  x\nfmt:\n  x\n' },
  { Makefile: 'build:\n\tx\ntest:\n\tx\nlint:\n\tx\nformat:\n\tx\n' },
  { 'Taskfile.yml': 'tasks:\n  build:\n    cmd: x\n  test:\n    cmd: x\n  lint:\n    cmd: x\n' },
];

const KINDS: Readonly<Record<CommandPurpose, string>> = {
  build: 'build',
  test: 'test',
  lint: 'lint',
  typecheck: 'types',
  format: 'no check',
};

const rowsOf = (files: Files) => {
  const view = viewOf(files);
  const profile = detectStack(view);
  return namedCommands(profile, profile.stack, view);
};
const ROWS = [...Object.values(PROJECTS).flat(), ...RUNNER_FILES].flatMap(rowsOf);
const NAMED = new Map(ROWS.map(({ command, purpose }) => [command, purpose]));
const kindOf = (command: string): string => checksIn(command)[0]?.kind ?? 'no check';

describe('a command that AGENTS.md names', () => {
  // Maven's `verify` and Gradle's `build` build the package and run the tests on the way.
  const TESTS_TOO = /^(?:\.\/)?(?:mvnw? verify|gradlew? build)$/;
  it.each([...NAMED])('%s, for the %s, counts as that at the end of a turn', (command, purpose) => {
    expect(kindOf(command)).toBe(TESTS_TOO.test(command) ? 'test' : KINDS[purpose]);
  });

  it('is here for each one that stands in the code', () => {
    const code = ['language-commands.ts', 'python-commands.ts']
      .map((file) => readFileSync(path.join(REPO_ROOT, 'src/core', file), 'utf8'))
      .join('\n');
    const written = [...code.matchAll(/\b(?:build|test|lint|format|typecheck): '([^']+)'/g)];
    expect(written.length).toBeGreaterThan(10);
    expect(written.map(([, command]) => command).filter((command = '') => !NAMED.has(command))).toEqual([]);
  });

  it('is here for each program that reads a file of its own', () => {
    const code = readFileSync(path.join(REPO_ROOT, 'src/core/runner-files.ts'), 'utf8');
    const programs = [...code.matchAll(/^ {2}\['(\w+)', \[[^\]]+\], \w+\],$/gm)].map(
      ([, program]) => program,
    );
    expect(programs).toContain('just');
    expect(programs.filter((program = '') => !NAMED.has(`${program} test`))).toEqual([]);
  });
});

describe('what a build tool runs besides', () => {
  it.each([
    ['zig test src/main.zig', 'test'],
    ['zig build -Doptimize=ReleaseSafe test --summary all', 'test'],
    ['zig build --summary all test', 'test'],
    ['zig build --release=fast', 'build'],
    ['zig build install', 'build'],
    ['zig build run', 'no check'],
    ['zig build run -- test', 'no check'],
    ['zig build --list-steps', 'no check'],
    ['zig build -l', 'no check'],
    ['zig fmt src', 'no check'],
    ['bundle exec rake db:migrate', 'no check'],
    ['bundle exec rake test:prepare', 'no check'],
    ['bundle install', 'no check'],
    ['uv build --wheel', 'build'],
    ['python -m build', 'build'],
    ['uv pip install build', 'no check'],
    ['deno task test', 'test'],
    ['deno task dev', 'no check'],
    ['deno test', 'test'],
    ['./gradlew build -x test', 'build'],
    ['./gradlew build -x :app:check', 'build'],
    ['./gradlew check -x test', 'build'],
    ['./gradlew build -x lint', 'test'],
    ['./gradlew test -x check', 'test'],
    ['./gradlew -x lint test', 'test'],
    ['mvn verify -DskipTests', 'build'],
    ['mvn verify -Dmaven.test.skip=true', 'build'],
    ['uv sync', 'no check'],
    ['poetry install', 'no check'],
    ['mvn package', 'build'],
  ])('%s: %s', (command, kind) => {
    expect(kindOf(command)).toBe(kind);
  });

  it.each([
    ['zig build', '--summary install '],
    ['zig build', '--summary all '],
    ['zig build', '-a '],
    ['zig build', 'install '],
    ['gradle', '-x test '],
    ['gradle', '-x -x '],
  ])('is read in linear time: %s with thousands of %j', (program, words) => {
    const started = processorTime();
    kindOf(`${program} ${words.repeat(5000)}x`);
    expect(processorTime() - started).toBeLessThan(timeLimit(1_000));
  });
});
