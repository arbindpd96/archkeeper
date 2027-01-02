import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { kitReader } from '../src/cli/kit.js';
import { languageCommands } from '../src/core/language-commands.js';
import { LANGUAGE_FILES } from '../src/core/language-files.js';
import { checkListed, type KnownLanguage, languagePath, loadLanguages } from '../src/core/languages.js';
import { viewOf } from './command-roots.js';
import { REPO_ROOT } from './helpers.js';
import { memoryReader } from './kit-fixtures.js';

const FORMATTER = { program: 'sunfmt', arguments: ['-w'], takes: ['.sun'], needs: [] };
const TESTS = { endWith: ['_test.sun'], start: ['func Test'], skip: ['.Skip('] };
const SOURCES = {
  read: '2027-01-02',
  formatter: 'https://example.com/format',
  tests: 'https://example.com/tests',
};
const LANGUAGE = {
  name: 'Sunday',
  foundBy: ['sun.mod'],
  formatter: FORMATTER,
  tests: TESTS,
  sources: SOURCES,
};

function load(change: object = {}, ids: readonly string[] = ['sunday']): KnownLanguage[] {
  const text = JSON.stringify({ ...LANGUAGE, ...change });
  return loadLanguages(ids, memoryReader(Object.fromEntries(ids.map((id) => [languagePath(id), text]))));
}

const formatterWith = (change: object): object => ({ formatter: { ...FORMATTER, ...change } });
const testsWith = (change: object): object => ({ tests: { ...TESTS, ...change } });

describe('the language files of the kit', () => {
  const folders = readdirSync(path.join(REPO_ROOT, 'packs/languages'));
  const ids = folders.filter((id) => existsSync(path.join(REPO_ROOT, languagePath(id))));

  it('are right, and each is in the list that the build takes in', () => {
    const languages = loadLanguages(ids, kitReader(REPO_ROOT));
    expect(() => {
      checkListed(languages, LANGUAGE_FILES);
    }).not.toThrow();
    expect(Object.keys(LANGUAGE_FILES).sort()).toEqual([...ids].sort());
  });

  it.each(Object.entries(LANGUAGE_FILES))('%s is proved by files that prove its commands too', (id, file) => {
    for (const proof of file.foundBy) {
      expect(languageCommands(viewOf({ [proof]: '' })).map(({ language }) => language)).toEqual([id]);
    }
  });
});

describe('a language file', () => {
  it('may leave its formatter out', () => {
    const sources = { ...SOURCES, formatter: undefined };
    expect(load({ formatter: undefined, sources })[0]?.formatter).toBeUndefined();
  });

  it.each([
    ...['./sunfmt', '/usr/bin/sunfmt', '-w', 'sunfmt -w', 'sunfmt.cmd', ''],
    ...['bash', 'npx', 'make', 'env', 'Bash', 'node', 'python3', 'ruby', 'dart', 'swift', 'prettier', 'ruff'],
  ])('never names the program %j', (program) => {
    expect(() => load(formatterWith({ program }))).toThrow('formatter.program');
  });

  it.each<[string, object, string]>([
    ['an argument without its dash', formatterWith({ arguments: ['write'] }), 'formatter.arguments[0]'],
    ['two arguments in one', formatterWith({ arguments: ['-w -s'] }), 'formatter.arguments[0]'],
    ['an argument with a path', formatterWith({ arguments: ['-o=/tmp/x'] }), 'formatter.arguments[0]'],
    ['an ending without its dot', formatterWith({ takes: ['sun'] }), 'formatter.takes[0]'],
    ['no ending', formatterWith({ takes: [] }), 'formatter.takes'],
    ['an empty needs without a source', { sources: { ...SOURCES, formatter: undefined } }, 'formatter.needs'],
    ['a source without a formatter', { formatter: undefined }, 'sources.formatter'],
    ['a proof in a folder', { foundBy: ['src/sun.mod'] }, 'foundBy[0]'],
    ['a proof above the root', { foundBy: ['..'] }, 'foundBy[0]'],
    ['no proof', { foundBy: [] }, 'foundBy'],
    ['a word of one character', testsWith({ skip: ['x'] }), 'tests.skip[0]'],
    ['a word over two lines', testsWith({ start: ['func\nTest'] }), 'tests.start[0]'],
    ['no name for test files', testsWith({ endWith: undefined }), 'tests.endWith'],
    ['a field it does not know', { pattern: '.' }, 'pattern'],
    ['a day that is none', { sources: { ...SOURCES, read: '2027-02-31' } }, 'sources.read'],
    ['an address that is none', { sources: { ...SOURCES, tests: 'example.com' } }, 'sources.tests'],
  ])('is refused with %s', (_what, change, field) => {
    expect(() => load(change)).toThrow(field);
  });

  it('is refused where another one takes the same ending', () => {
    expect(() => load({}, ['monday', 'sunday'])).toThrow(
      'has .sun, as packs/languages/monday/language.json has',
    );
  });

  it('is refused while the build would leave it out', () => {
    expect(() => {
      checkListed(load(), LANGUAGE_FILES);
    }).toThrow('is not in LANGUAGE_FILES');
  });
});
