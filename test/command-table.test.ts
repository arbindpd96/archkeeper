import { describe, expect, it } from 'vitest';
import { detectStack } from '../src/core/detect.js';
import { projectValues } from '../src/core/project-values.js';
import type { Stack } from '../src/core/schema-parts.js';
import { stackSummary } from '../src/core/stack-profile.js';
import { named, packageJson, pyproject, viewOf } from './command-roots.js';
import { ONE_READING, timesReference } from './time-limit.js';

type Files = Readonly<Record<string, string>>;

describe('the runner file of a project', () => {
  it.each<[string, Files, string[]]>([
    [
      'a Makefile',
      { Makefile: '.PHONY: test\nbuild: a b\n\tx\ntest lint: build\n\tx\nfmt:\n\tx\n' },
      ['make build', 'make test', 'make lint', 'make fmt'],
    ],
    ['a Makefile with Windows line ends', { Makefile: 'test:\r\n\tx\r\n' }, ['make test']],
    ['a double colon', { Makefile: 'test::\n\tx\n' }, ['make test']],
    [
      'variables, patterns, other names and an include',
      {
        Makefile:
          'TEST := x\ntest := x\nlint: FLAGS = x\ntest-all:\n\tx\n%: common-%\n\tx\ninclude common.mk\n',
      },
      [],
    ],
    ['a comment and a recipe line', { Makefile: '# test: x\nall:\n\ttest: x\n' }, []],
    [
      'a justfile',
      { justfile: 'build:\n  x\n@test: build\n  x\nfmt:\n  x\n' },
      ['just build', 'just test', 'just fmt'],
    ],
    [
      'recipes whose arguments may be left out',
      { '.justfile': "test *args:\n  x\nlint mode='all':\n  x\n" },
      ['just test', 'just lint'],
    ],
    ['recipes that need one', { justfile: 'test name:\n  x\nlint +files:\n  x\n' }, []],
    ['a variable in a justfile', { justfile: "test := 'x'\nalias lint := check\n" }, []],
    [
      'a Taskfile',
      {
        'Taskfile.yml':
          "version: '3'\n\nvars:\n  lint: x\n\ntasks:\n  # all\n  build:\n    deps: [x]\n  test:\n    cmds:\n      - x\n  web:\n    lint: x\n",
      },
      ['task build', 'task test'],
    ],
    [
      'tasks that nobody may start alone',
      {
        'Taskfile.yaml':
          'tasks:\n  build:\n    cmd: x\n  test:\n    internal: true\n    requires:\n      vars: [A]\n',
      },
      ['task build'],
    ],
    [
      'two of them',
      { justfile: 'test:\n  x\n', Makefile: 'test:\n\tx\nlint:\n\tx\n' },
      ['just test', 'make lint'],
    ],
    ['a name with marks in it', { Makefile: 'te`st:\n\tx\na|b:\n\tx\n' }, []],
  ])('gives the commands of %s', (_name, files, expected) => {
    expect(named(files)).toEqual(expected);
  });

  it('fills only what detection leaves open', () => {
    const Makefile = 'build:\n\tx\ntest:\n\tx\n';
    expect(named({ 'package.json': packageJson(['test']), Makefile })).toEqual([
      'make build',
      'npm run test',
    ]);
    expect(named({ 'pyproject.toml': pyproject(['pytest']), Makefile })).toEqual(['make build', 'pytest']);
  });

  it('is read in linear time', () => {
    const long = [
      'a '.repeat(200_000),
      `test${' '.repeat(200_000)}`,
      `.PHONY: ${'a \\\n'.repeat(100_000)}`,
      Array.from({ length: 40_000 }, (_, at) => `.PHONY: t${String(at)}\nt${String(at)}:\n`).join(''),
      `test ${'a=b '.repeat(100_000)}`,
      '  a:\n'.repeat(100_000),
      `${' '.repeat(100_000)}a:\n`,
    ];
    const times = timesReference(() => {
      for (const text of long) {
        expect(named({ Makefile: text, justfile: text, 'Taskfile.yml': `tasks:\n${text}` })).toEqual([]);
      }
    });
    expect(times).toBeLessThan(ONE_READING);
  });
});

describe('the scripts of package.json', () => {
  it.each<[string, string[], string[]]>([
    ['eslint and prettify', ['eslint', 'prettify', 'check:lint'], ['npm run eslint', 'npm run prettify']],
    ['the usual names first', ['lint', 'eslint', 'fmt', 'prettier'], ['npm run lint', 'npm run fmt']],
  ])('count by other names too: %s', (_name, scripts, expected) => {
    expect(named({ 'package.json': packageJson(scripts) })).toEqual(expected);
  });
});

describe('the files of a language', () => {
  const GO = ['go build ./...', 'go test ./...'];
  const CARGO = ['cargo build', 'cargo test'];
  it.each<[string, Files, string[]]>([
    ['a Go program', { 'go.mod': '', 'main.go': '// x\npackage main\n' }, GO],
    ['a Go program below cmd', { 'go.mod': '', 'cmd/x/main.go': '' }, GO],
    [
      'a Go library with a linter',
      { 'go.mod': '', 'x.go': 'package mainly\n', '.golangci.yml': '' },
      ['go test ./...', 'golangci-lint run'],
    ],
    ['a Go workspace without a module in its root', { 'go.work': '' }, []],
    ['Rust', { 'Cargo.toml': '[package]\n' }, CARGO],
    [
      'Rust with both tools',
      { 'Cargo.toml': '', 'clippy.toml': '', '.rustfmt.toml': '' },
      [...CARGO, 'cargo clippy', 'cargo fmt'],
    ],
    [
      'Rust with a table for clippy',
      { 'Cargo.toml': '[workspace.lints.clippy]\n' },
      [...CARGO, 'cargo clippy'],
    ],
    [
      'Maven and Gradle',
      { mvnw: '', 'pom.xml': '', gradlew: '', 'build.gradle': '' },
      ['./mvnw verify', './mvnw test'],
    ],
    ['Gradle', { gradlew: '', 'settings.gradle.kts': '' }, ['./gradlew build', './gradlew test']],
    ['Gradle without its wrapper', { 'build.gradle.kts': '' }, ['gradle build', 'gradle test']],
    ['Maven without its wrapper', { 'pom.xml': '' }, ['mvn verify', 'mvn test']],
    ['one solution', { 'App.slnx': '', 'App.csproj': '' }, ['dotnet build', 'dotnet test']],
    ['one project of .NET', { 'App.fsproj': '' }, ['dotnet build', 'dotnet test']],
    ['two solutions', { 'A.sln': '', 'B.sln': '' }, []],
    ['a solution with a build script', { 'A.sln': '', 'build.sh': '' }, []],
    ['Zig with a test step', { 'build.zig': 'b.step("test", "x")' }, ['zig build', 'zig build test']],
    ['Zig without one', { 'build.zig': 'b.step("run", "test")' }, ['zig build']],
    [
      'Ruby with RSpec',
      { Gemfile: 'gem "rubocop"\n', '.rspec': '', '.rubocop.yml': '', Rakefile: 'task :test\n' },
      ['bundle exec rspec', 'bundle exec rubocop'],
    ],
    [
      'a gem that names rubocop',
      { Gemfile: 'gemspec\n', 'x.gemspec': '  s.add_dependency "rubocop"\n', '.rubocop.yml': '' },
      ['bundle exec rubocop'],
    ],
    [
      'Ruby with settings for a rubocop it does not name',
      { Gemfile: '# gem "rubocop"\n', '.rspec': '', '.rubocop.yml': '' },
      ['bundle exec rspec'],
    ],
    ['Ruby with a test task', { Gemfile: '', Rakefile: 'task "test" do\nend\n' }, ['bundle exec rake test']],
    [
      'Ruby with its own test task',
      { Gemfile: '', Rakefile: 'Rake::TestTask.new do |t|\n' },
      ['bundle exec rake test'],
    ],
    ['Ruby whose tests we cannot see', { Gemfile: '', Rakefile: 'task default: :test\n  task :test\n' }, []],
    [
      'PHP',
      { 'composer.json': packageJson(['test', 'fmt', 'x']) },
      ['composer run test', 'composer run fmt'],
    ],
    ['PHP that does not parse', { 'composer.json': '{' }, []],
  ])('gives the commands of %s', (_name, files, expected) => {
    expect(named(files)).toEqual(expected);
  });

  it('comes after the runner file', () => {
    const Makefile = 'test:\n\tx\nlint:\n\tx\nfmt:\n\tx\n';
    const files = { 'go.mod': '', 'cmd/x/main.go': '', '.golangci.yml': '', Makefile };
    expect(named(files)).toEqual(['go build ./...', 'make test', 'make lint', 'make fmt']);
  });

  it('is among the languages detection reports, which change no stack', () => {
    const profile = detectStack(viewOf({ 'go.mod': '', 'package.json': '{}' }));
    expect([profile.languages, profile.stack]).toEqual([['javascript', 'go'], ['ts']]);
    expect(stackSummary(detectStack(viewOf({ 'App.sln': '' })))).toBe('.NET');
  });
});

describe('a project with several languages', () => {
  const PACKS = pyproject(['ruff', 'black']);
  const MATURIN = '[build-system]\nbuild-backend = "maturin"\n';
  const PAGE = packageJson(['build', 'lint']);
  it.each<[string, Files, string[]]>([
    [
      'Rust beside Python without tests, which fills what is open',
      { 'Cargo.toml': '', 'pyproject.toml': PACKS },
      ['ruff check .', 'black .', 'cargo build', 'cargo test'],
    ],
    [
      'Rust with both tools, which maturin packs for Python',
      {
        'Cargo.toml': '[lints.clippy]\n',
        'rustfmt.toml': '',
        'pyproject.toml': pyproject(['ruff', 'black'], MATURIN),
      },
      ['cargo build', 'cargo test', 'cargo clippy', 'cargo fmt'],
    ],
    [
      'a Python package whose inside is Rust',
      { 'Cargo.toml': '[lints.clippy]\n', 'pyproject.toml': pyproject(['pytest'], MATURIN) },
      ['pytest'],
    ],
    [
      'a Go server with a web page',
      { 'go.mod': '', 'cmd/x/main.go': '', 'package.json': PAGE },
      ['npm run build', 'npm run lint', 'go build ./...', 'go test ./...'],
    ],
    [
      'a Go server with a web page and a Makefile that lints',
      { 'go.mod': '', 'package.json': PAGE, Makefile: 'lint:\n\tx\n' },
      ['npm run build', 'go test ./...', 'make lint'],
    ],
    [
      'Rust with a package.json for one format',
      {
        'Cargo.toml': '',
        'package.json': packageJson(['format']),
        justfile: 'test:\n  x\nlint:\n  x\nformat:\n  x\n',
      },
      ['cargo build', 'just test', 'just lint', 'just format'],
    ],
    [
      'Rust and Python that are both tested',
      {
        'Cargo.toml': '',
        'pyproject.toml': pyproject(['pytest', 'ruff']),
        'README.md': '`cargo test`',
      },
      ['pytest', 'ruff check .', 'ruff format .', 'cargo build', 'cargo test'],
    ],
    [
      'JavaScript without tests beside Python',
      { 'package.json': packageJson(['build']), 'pyproject.toml': pyproject(['pytest']) },
      ['npm run build', 'pytest'],
    ],
    [
      'JavaScript beside Python without tests',
      { 'package.json': packageJson(['test']), 'pyproject.toml': pyproject(['ruff']) },
      ['npm run test', 'ruff check .', 'ruff format .'],
    ],
    [
      'an app with a Gemfile for one tool',
      { 'package.json': packageJson(['test']), Gemfile: '', '.rubocop.yml': '' },
      ['npm run test'],
    ],
    [
      'JavaScript and Rust, with a Makefile',
      {
        'package.json': packageJson(['test']),
        'Cargo.toml': '',
        Makefile: 'build:\n\tx\ntest:\n\tcargo test\n',
      },
      ['npm run test', 'cargo test', 'make build'],
    ],
  ])('names no purpose twice for a language without tests: %s', (_name, files, expected) => {
    expect(named(files)).toEqual(expected);
  });

  const rows = (files: Files, stack?: Stack[]): string => {
    const view = viewOf(files);
    const profile = detectStack(view);
    return JSON.stringify(projectValues(profile, stack ?? profile.stack, view));
  };

  it('says whose command each is, and nothing of it with one language', () => {
    const both = {
      'tsconfig.json': '',
      'package.json': packageJson(['test']),
      'go.mod': '',
      'README.md': 'go test ./...',
    };
    expect(rows(both)).toMatch(
      /npm run test` +\| Run the tests \(TypeScript\) \|.*go test .\/\.\.\.` +\| Run the tests \(Go\)/,
    );
    expect(rows({ 'go.mod': '' })).toMatch(/go test .\/\.\.\.` +\| Run the tests \|/);
    expect(rows(both, [])).toMatch(/go test .\/\.\.\.` +\| Run the tests \|/);
  });

  it('leaves the names out where only JavaScript and Python stand side by side', () => {
    const files = { 'package.json': packageJson(['test']), 'pyproject.toml': pyproject(['pytest']) };
    expect(rows(files)).toMatch(/npm run test` +\| Run the tests \|.*pytest` +\| Run the tests \|/);
  });

  it('reports no language that stands beside another without tests', () => {
    const beside = { 'package.json': '{}', Gemfile: '' };
    expect(detectStack(viewOf(beside)).languages).toEqual(['javascript']);
    expect(detectStack(viewOf({ Gemfile: '' })).languages).toEqual(['ruby']);
  });
});
