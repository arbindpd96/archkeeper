import { describe, expect, it } from 'vitest';
import { detectStack } from '../src/core/detect.js';
import { projectValues } from '../src/core/project-values.js';
import { named, viewOf } from './command-roots.js';

type Files = Readonly<Record<string, string>>;

describe('a command that other files in the root would stop', () => {
  it.each<[string, Files, string[]]>([
    [
      'a Makefile whose targets have the names of a folder and a file',
      { Makefile: 'test:\n\tx\nlint:\n\tx\nfmt:\n\tx\n', 'Test/a.txt': '', lint: '' },
      ['make fmt'],
    ],
    [
      'the same targets as .PHONY lists them',
      {
        Makefile: '.PHONY: all \\\n  lint\n.PHONY: test\ntest:\n\tx\nlint:\n\tx\n',
        'test/a.txt': '',
        lint: '',
      },
      ['make test', 'make lint'],
    ],
    [
      'a target build, whose folder it may have made itself',
      { Makefile: 'build:\n\tx\n', 'build/app.js': '' },
      ['make build'],
    ],
    [
      'a target that only a comment behind .PHONY names',
      { Makefile: '.PHONY: all # test\ntest:\n\tx\n', 'test/a.txt': '' },
      [],
    ],
    ['a justfile beside a folder test', { justfile: 'test:\n  x\n', 'test/a.txt': '' }, ['just test']],
    ['two projects of .NET', { 'A.csproj': '', 'B.vbproj': '' }, []],
    [
      'a solution beside a project of another name',
      { 'Shop.sln': '', 'Web.csproj': '' },
      ['dotnet build Shop.sln', 'dotnet test Shop.sln'],
    ],
    [
      'a solution beside two projects, with the new test runner',
      {
        'Shop.slnx': '',
        'Shop.csproj': '',
        'Web.csproj': '',
        'global.json': '{ "test": { "runner": "Microsoft.Testing.Platform" } }',
      },
      ['dotnet build Shop.slnx', 'dotnet test --solution Shop.slnx'],
    ],
    ['a solution whose name is no plain word', { 'My $(shop).sln': '', 'Web.csproj': '' }, []],
  ])('is right or not named: %s', (_name, files, expected) => {
    expect(named(files)).toEqual(expected);
  });
});

describe('a test script that keeps watching', () => {
  const WATCHING = { 'package.json': JSON.stringify({ scripts: { test: 'jest --watch' } }) };
  const WORDS = 'Run the tests; keeps watching, so do not wait for it';
  const rows = (files: Files): string => {
    const view = viewOf(files);
    const profile = detectStack(view);
    return JSON.stringify(projectValues(profile, profile.stack, view));
  };

  it('says not to wait for it', () => {
    expect(rows(WATCHING)).toContain(WORDS);
  });

  it('gives way to a runner file', () => {
    const files = { ...WATCHING, Makefile: 'test:\n\tx\n' };
    expect(named(files)).toEqual(['make test']);
    expect(rows(files)).not.toContain('watching');
  });

  it.each([
    ['one that ends', { 'test:ci': 'jest --ci' }, 'test:ci'],
    ['the first of several', { 'test:unit': 'jest unit', 'test:run': 'jest' }, 'test:run'],
    ['one that starts it and turns the watching off', { 'test:ci': 'npm test -- --watch=false' }, 'test:ci'],
    ['none that watches as well', { 'test:ci': 'jest --watchAll', 'test:unit': 'jest unit' }, 'test:unit'],
    ['none that only starts it again', { 'test:ci': 'npm run test -- --ci' }, 'test'],
    ['none that npm wrote', { 'test:unit': 'echo "Error: no test specified" && exit 1' }, 'test'],
    ['none of another name', { 'test:e2e': 'playwright test' }, 'test'],
  ])('gives way to a script beside it: %s', (_name, beside, script) => {
    const scripts = { test: 'jest --watch', ...beside };
    const files = { 'package.json': JSON.stringify({ scripts }) };
    expect(named(files)).toEqual([`npm run ${script}`]);
    expect(rows(files).includes(WORDS)).toBe(script === 'test');
  });

  it('stays in its row where it ends by itself', () => {
    const scripts = { test: 'jest', 'test:ci': 'jest --ci' };
    expect(named({ 'package.json': JSON.stringify({ scripts }) })).toEqual(['npm run test']);
  });

  it('still shows that the app is tested, so another language stands beside it', () => {
    expect(named({ ...WATCHING, 'Cargo.toml': '' })).toEqual(['npm run test']);
  });
});
