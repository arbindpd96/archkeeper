import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readAccidents } from '../benchmarks/numbers/accidents.mjs';
import { extractList, type PinnedRepository, storedList } from '../benchmarks/numbers/everyday.mjs';
import { countsOf, type GuardSetup, verdictsOf } from '../benchmarks/numbers/guard-verdicts.mjs';
import { REPO_ROOT, tempDir, writeFiles } from './helpers.js';

const COMMIT = 'a'.repeat(40);

/** A project with two fixed rules, and this checkout's built hooks. */
function guardSetup(): GuardSetup {
  const project = tempDir();
  const settings = { permissions: { deny: ['Read(**/.env)', 'Bash(rm -rf:*)', 'Bash(tree:*)'] } };
  writeFiles(project, { '.claude/settings.json': JSON.stringify(settings) });
  return { hooksDir: path.join(REPO_ROOT, 'dist/hooks'), project };
}

function pinned(name: string): PinnedRepository {
  return { name, address: `https://github.com/example/${name}`, commit: COMMIT, licence: 'MIT' };
}

// Every line here is judged as text; none is run.
describe('the verdicts on command lines', () => {
  it('gives each of the four, in the order of the lines', async () => {
    const lines = [
      'npm test',
      'git reset --hard',
      'git push --force origin main',
      'rm -rf dist',
      'npm run clean && rm -rf build; tsc',
      'rm -rf ~',
      'treefmt --check',
    ];
    const verdicts = await verdictsOf(lines, guardSetup());
    expect(verdicts).toEqual(['passes', 'asks', 'refused', 'fixedRule', 'fixedRule', 'refused', 'passes']);
    expect(countsOf(verdicts)).toEqual({ total: 7, passes: 2, asks: 1, refused: 4, fixedRule: 2 });
  });

  it.each([
    'tsc & rm -rf dist',
    '(cd app && rm -rf dist)',
    'echo $(rm -rf dist)',
    'CI=1 NAME="a b" rm -rf dist',
    'time rm -rf dist',
    'timeout 30 rm -rf dist',
    'if true; then rm -rf dist; fi',
  ])('applies a fixed rule to each command of a line, as Claude Code does: %s', async (line) => {
    expect(await verdictsOf([line], guardSetup())).toEqual(['fixedRule']);
  });

  it.each(['npm run tree', 'echo tree', 'git log --graph'])(
    'applies none where no command starts with its words: %s',
    async (line) => {
      expect(await verdictsOf([line], guardSetup())).toEqual(['passes']);
    },
  );

  it('keeps the order with more lines than run at once', async () => {
    const lines = Array.from({ length: 20 }, (_, index) => (index % 3 === 0 ? 'git reset --hard' : 'ls'));
    const expected = lines.map((line) => (line === 'ls' ? 'passes' : 'asks'));
    expect(await verdictsOf(lines, guardSetup())).toEqual(expected);
  });

  it('stops when the guard cannot run, and never counts the line as passed', async () => {
    const setup = { ...guardSetup(), hooksDir: tempDir() };
    await expect(verdictsOf(['npm test'], setup)).rejects.toThrow('the guard ended with 1 on "npm test"');
  });
});

describe('the list of everyday lines', () => {
  const manifest = (scripts: Record<string, unknown>): string => JSON.stringify({ scripts });

  it('takes every script of every manifest once a repository, sorted, and none of node_modules', () => {
    const folder = tempDir();
    writeFiles(folder, {
      'one/.git/HEAD': `${COMMIT}\n`,
      'one/package.json': manifest({ test: 'vitest', build: 'tsc', odd: 1, empty: ' ' }),
      'one/packages/a/package.json': `\uFEFF${manifest({ test: 'vitest', clean: 'rm -rf dist' })}`,
      'one/node_modules/b/package.json': manifest({ test: 'never' }),
      'one/broken/package.json': '{ "scripts": ',
      'two/.git/HEAD': `${COMMIT}\n`,
      'two/package.json': manifest({ test: 'vitest' }),
    });
    expect(extractList(folder, [pinned('one'), pinned('two')])).toEqual({
      repositories: [
        { ...pinned('one'), manifests: 3, unreadable: 1, lines: ['rm -rf dist', 'tsc', 'vitest'] },
        { ...pinned('two'), manifests: 1, unreadable: 0, lines: ['vitest'] },
      ],
    });
  });

  it('refuses a repository that is not at its pinned commit', () => {
    const folder = tempDir();
    writeFiles(folder, { 'one/.git/HEAD': `${'b'.repeat(40)}\n` });
    expect(() => extractList(folder, [pinned('one')])).toThrow(`the list pins ${COMMIT}`);
  });

  it('is stored for the very repositories and commits that the corpus pins', () => {
    const corpus = JSON.parse(readFileSync(path.join(REPO_ROOT, 'scripts/corpus.json'), 'utf8')) as {
      repositories: PinnedRepository[];
    };
    const named = ({ name, address, commit, licence }: PinnedRepository): PinnedRepository => ({
      name,
      address,
      commit,
      licence,
    });
    expect(storedList().repositories.map(named)).toEqual(corpus.repositories.map(named));
  });
});

describe('the list of accidents', () => {
  const entry = { command: 'rm -rf /', source: 'https://example.com/report', date: '2026-05-01' };

  it('is read with the sum that shows it never changed', () => {
    const dir = tempDir();
    const text = JSON.stringify([entry]);
    writeFiles(dir, { 'list.json': text });
    const sha256 = createHash('sha256').update(text).digest('hex');
    expect(readAccidents(path.join(dir, 'list.json'))).toEqual({ entries: [entry], sha256 });
  });

  it.each([
    ['[]', 'must hold at least one entry'],
    [JSON.stringify([entry, { ...entry, source: '' }]), 'entry 2 of'],
  ])('refuses %s', (text, problem) => {
    const dir = tempDir();
    writeFiles(dir, { 'list.json': text });
    expect(() => readAccidents(path.join(dir, 'list.json'))).toThrow(problem);
  });
});
