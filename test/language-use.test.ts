import { describe, expect, it } from 'vitest';
import { named, packageJson, pyproject } from './command-roots.js';
import { processorTime, timeLimit } from './time-limit.js';

type Files = Readonly<Record<string, string>>;

const APP = { 'package.json': packageJson(['build', 'test']), 'Cargo.toml': '[workspace]\n' };
const NPM = ['npm run build', 'npm run test'];
const BOTH = [...NPM, 'cargo build', 'cargo test'];
const CI = '.github/workflows/ci.yml';

describe('a language beside an app with tests', () => {
  it.each<[string, Files, string[]]>([
    ['nothing says so', APP, NPM],
    ['a script builds it in its own way', { ...APP, [CI]: '- run: cargo build --target wasm32\n' }, NPM],
    ['only the rows of an earlier setup do', { ...APP, 'AGENTS.md': '| `cargo test` |\n' }, NPM],
    ['its CI tests it', { ...APP, [CI]: '- run: cargo +nightly --locked test --all\n' }, BOTH],
    ['its CI uses another runner', { ...APP, '.gitlab-ci.yml': 'script: cargo nextest run\n' }, BOTH],
    ['a page tells people to test it', { ...APP, 'CONTRIBUTING.md': 'Run `cargo test`.\n' }, BOTH],
    [
      'a script tests it',
      { ...APP, 'package.json': '{"scripts":{"build":"x","test":"vitest && cargo test"}}' },
      BOTH,
    ],
  ])('has rows only where the project tests it: %s', (_name, files, expected) => {
    expect(named(files)).toEqual(expected);
  });

  it.each<[string, Files, string, string]>([
    ['Go', { 'go.mod': '' }, 'go test -race ./...', 'go test ./...'],
    ['.NET', { 'App.sln': '' }, 'dotnet test App.sln', 'dotnet test'],
    ['Java', { gradlew: '', 'build.gradle': '' }, './gradlew :app:check', './gradlew test'],
  ])('is proved by its own words: %s', (_name, files, line, command) => {
    const app = { ...files, 'pyproject.toml': pyproject(['pytest']) };
    expect(named(app)).toEqual(['pytest']);
    expect(named({ ...app, 'README.md': line })).toContain(command);
  });

  it.each([
    '.github/CONTRIBUTING.md',
    'docs/CONTRIBUTING.md',
    'DEVELOPMENT.md',
    '.travis.yml',
    '.cirrus.yml',
    'Jenkinsfile',
  ])('is looked for in %s', (file) => {
    expect(named({ ...APP, [file]: 'cargo test\n' })).toEqual(BOTH);
  });

  it.each([
    'cargo --manifest-path core/Cargo.toml test',
    'cargo llvm-cov --all',
    'cargo hack --each-feature test',
  ])('is proved by %s', (line) => {
    expect(named({ ...APP, [CI]: `- run: ${line}\n` })).toEqual(BOTH);
  });

  it.each(['go -C server test ./...', 'ginkgo -r'])('is proved for Go by %s', (line) => {
    const app = { 'package.json': packageJson(['test']), 'go.mod': '' };
    expect(named({ ...app, [CI]: `- run: ${line}\n` })).toContain('go test ./...');
  });

  it('needs no proof where its own files name a test, or where no other language has one', () => {
    expect(named({ ...APP, 'Cargo.toml': '', Gemfile: '', '.rspec': '' })).toContain('bundle exec rspec');
    expect(named({ 'package.json': packageJson(['format']), 'Cargo.toml': '' })).toContain('cargo test');
  });

  it.each(['gradle mvn ', 'cargo -a ', 'cargo hack -a b '])('is looked for in linear time: %s', (text) => {
    const files = { ...APP, 'pom.xml': '', 'README.md': text.repeat(40_000) };
    const started = processorTime();
    expect(named(files)).toEqual(NPM);
    expect(processorTime() - started).toBeLessThan(timeLimit(1_000));
  });
});
