import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  foldersOf,
  marksOf,
  placesOf,
  rowsOfMap,
  rowsThatHold,
  verdictOn,
  type DrawnFolder,
} from '../benchmarks/first-map/rules.mjs';
import { REPO_ROOT } from './helpers.js';

const read = (file: string): unknown => JSON.parse(readFileSync(path.join(REPO_ROOT, file), 'utf8'));
const files = (folder: string, count: number): string[] =>
  Array.from({ length: count }, (_, index) => `${folder}f${String(index)}.ts`);
const TRACKED = [...files('src/big/', 18), ...files('src/small/', 2)];

describe('the place of the work', () => {
  it('knows the folders of one and two levels, and no file', () => {
    expect(foldersOf(['a.ts', 'src/b.ts', 'src/core/deep/c.ts'])).toEqual(['src/', 'src/core/']);
  });

  it('takes a row with half of the files and a tenth of the project, and none beyond either limit', () => {
    const rows = ['src/', 'src/big/', 'src/small/'];
    expect(rowsThatHold(rows, ['src/small/f0.ts', 'src/big/f0.ts'], TRACKED)).toEqual(['src/small/']);
    expect(rowsThatHold(rows, ['src/small/f0.ts', ...files('src/big/', 2)], TRACKED)).toEqual([]);
    expect(rowsThatHold(rows, ['src/small/f0.ts'], TRACKED.slice(1))).toEqual([]);
  });

  it('marks a hit, a folder the map leaves out, and work that no folder holds', () => {
    const small = { files: ['src/small/f0.ts'] };
    const big = { files: ['src/big/f0.ts'] };
    expect(marksOf([small, big], ['src/small/'], TRACKED)).toBe('H-');
    expect(marksOf([small, big], ['src/'], TRACKED)).toBe('o-');
  });

  it('adds the marks up', () => {
    expect(placesOf(['HHH-o', 'oH---', '-----'])).toEqual({
      projects: 3,
      newest: 1,
      newestPossible: 2,
      commits: 15,
      hits: 4,
      hitsPossible: 6,
      threeOfFive: 1,
    });
  });
});

describe('the purpose of a folder', () => {
  it('reads the folders of a written map with and without a purpose, and no other line', () => {
    const layout = ['| Folder | Purpose |', '| --- | --- |', '| `src/`  | `The code` |', '| `test/` |  |'];
    expect(rowsOfMap(layout)).toEqual([
      { folder: 'src/', purpose: 'The code' },
      { folder: 'test/', purpose: '' },
    ]);
  });

  const judged = (right: boolean) => ({ readme: 'The code', judged: { purpose: 'Code', right } });
  it.each([
    ['not shown', judged(true), undefined],
    ['right', judged(true), 'Code'],
    ['wrong', judged(false), 'Code'],
    ['not judged yet', judged(true), 'Other words'],
    ['not judged yet', { readme: 'The code' }, 'Code'],
    ['missing', judged(true), ''],
    ['not checkable', { readme: null }, 'Code'],
    ['rightly empty', { readme: null }, ''],
  ])('is %s', (verdict, folder, purpose) => {
    expect(verdictOn(folder, purpose)).toBe(verdict);
  });
});

describe('the stored files', () => {
  const corpus = read('scripts/corpus.json') as { repositories: { name: string }[] };
  const names = corpus.repositories.map(({ name }) => name);
  const commits = read('benchmarks/first-map/commits.json') as {
    project: string;
    commits: { commit: string; files: string[] }[];
  }[];
  const folders = read('benchmarks/first-map/folders.json') as DrawnFolder[];
  const result = read('benchmarks/first-map/result.json') as {
    places: Record<string, number>;
    rows: { all: number; withPurpose: number };
    purposes: Record<'withManifest' | 'withoutManifest', Record<string, number>>;
    marks: Record<string, string>;
  };
  const placeOf = (project: string, start: string): number => {
    const of = commits.find((one) => one.project === project)?.commits ?? [];
    return of.findIndex(({ commit }) => commit.startsWith(start));
  };
  const total = (counts: Record<string, number>): number =>
    Object.values(counts).reduce((sum, count) => sum + count, 0);

  it('hold five commits of each public project', () => {
    expect(commits.map(({ project }) => project)).toEqual(names);
    for (const one of commits) expect(one.commits).toHaveLength(5);
    for (const one of commits.flatMap((project) => project.commits)) {
      expect(one.commit).toMatch(/^[\da-f]{40}$/);
      expect(one.files.length).toBeGreaterThan(0);
    }
  });

  it('hold 30 folders with a manifest and 30 without, and judge only what a README says', () => {
    expect(folders.filter(({ manifest }) => manifest)).toHaveLength(30);
    expect(folders.filter(({ manifest }) => !manifest)).toHaveLength(30);
    for (const { project, readme, judged } of folders) {
      expect(names).toContain(project);
      if (judged !== undefined) expect(readme).not.toBeNull();
    }
  });

  it('hold a result whose sums follow from its marks, with every purpose judged', () => {
    expect(Object.keys(result.marks)).toEqual(names);
    expect(placesOf(Object.values(result.marks))).toEqual(result.places);
    for (const counts of Object.values(result.purposes)) {
      expect(total(counts)).toBe(30);
      expect(counts).not.toHaveProperty('not judged yet');
    }
  });

  describe('agree with the pages', () => {
    const textOf = (page: string): string =>
      readFileSync(path.join(REPO_ROOT, 'benchmarks/first-map', page), 'utf8');
    const page = textOf('README.md');
    const cellsOf = (label: string): string[] | undefined =>
      page
        .split(/\r?\n/)
        .map((line) => line.split('|').map((cell) => cell.trim()))
        .find((cells) => cells[1] === label)
        ?.slice(2, -1);
    const { projects, newest, newestPossible, commits: all, hits, hitsPossible, threeOfFive } = result.places;

    it.each([
      ['Projects where the newest commit is a hit', newest, projects],
      ['Projects where any folder of one or two levels could have been one', newestPossible, projects],
      ['Commits that are a hit', hits, all],
      ['Commits for which any folder of one or two levels could have been one', hitsPossible, all],
      ['Projects with at least three hits in five', threeOfFive, projects],
    ])('%s', (label, count, of) => {
      expect(cellsOf(label)).toEqual([`${String(count)} of ${String(of)}`]);
    });

    it.each([
      ['Fits the README, also where it says less', 'right'],
      ['Something else, or something that misleads', 'wrong'],
      ['Nothing, though the README says it', 'missing'],
      ['Something, but no README says it: not judged', 'not checkable'],
      ['Nothing, and no README says it', 'rightly empty'],
      ['The folder has no row', 'not shown'],
    ])('%s', (label, verdict) => {
      const { withManifest, withoutManifest } = result.purposes;
      expect(cellsOf(label)).toEqual(
        [withManifest, withoutManifest].map((half) => String(half[verdict] ?? 0)),
      );
    });

    it('in the numbers between the tables', () => {
      const [, later, possible] = /of them (\d+) are a hit, and (\d+) could/.exec(page) ?? [];
      expect([later, possible].map(Number)).toEqual([
        Number(hits) - Number(newest),
        Number(hitsPossible) - Number(newestPossible),
      ]);
      expect(page).toContain(
        `${String(result.rows.withPurpose)} of ${String(result.rows.all)} rows have a purpose`,
      );
    });

    it('in the hits that are named as doubtful', () => {
      const named = [...textOf('how-chosen.md').matchAll(/^ +\| (\S+) +\| `([\da-f]{8})` +\|/gm)];
      let first = 0;
      for (const [, project = '', start = ''] of named) {
        const place = placeOf(project, start);
        expect(result.marks[project]?.[place]).toBe('H');
        first += Number(place === 0);
      }
      expect(named).toHaveLength(5);
      expect(page).toContain(
        `it would be ${String(Number(hits) - 5)} of ${String(all)}, and ${String(Number(newest) - first)} of`,
      );
    });
  });
});
