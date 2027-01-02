import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { hasUncounted, scoreText } from '../src/cli/doctor-report.js';
import { BRAND } from '../src/core/brand.js';
import { type DoctorFinding, SEVERITIES } from '../src/core/doctor/finding.js';
import { memoryScore, nextFix, scoreBadge, type ScoredMemory } from '../src/core/doctor/score.js';

type Row = readonly [id: string, severity: DoctorFinding['severity'], more?: Partial<DoctorFinding>];

function found([id, severity, more]: Row): DoctorFinding {
  const words = { problem: 'p', why: 'w', fix: 'f' };
  return { id, severity, file: 'CLAUDE.md', line: 1, local: false, ...words, ...more } as DoctorFinding;
}

function read(findings: readonly DoctorFinding[]): ScoredMemory {
  return { findings, isRead: true };
}

/** The estimate every project with a memory file gets. */
const ESTIMATE: Row = ['MEM-13', 'info'];
const ERROR: Row = ['MEM-01', 'error'];
const WARNING: Row = ['MEM-14', 'warn'];

function times(count: number, row: Row): Row[] {
  return Array.from({ length: count }, () => row);
}

function valueWith(...rows: Row[]): number | null {
  return memoryScore(read([ESTIMATE, ...rows].map(found))).value;
}

describe('the weights of the score', () => {
  it.each<readonly [string, Row[], number]>([
    ['nothing wrong', [], 100],
    ['one error', [ERROR], 80],
    ['two errors', times(2, ERROR), 64],
    ['three errors', times(3, ERROR), 51],
    ['a private file imported', [['MEM-21', 'warn']], 80],
    ['a likely secret', [['MEM-26', 'warn']], 80],
    ['hidden characters', [['MEM-27', 'warn']], 80],
    ['one other warning', [WARNING], 95],
    ['imports after a fence that never closes', [['MEM-04', 'warn']], 80],
    ['a file saved as UTF-16', [['MEM-08', 'warn']], 80],
    ['an AGENTS.md that nothing imports', [['MEM-09', 'warn']], 80],
    ['a rule over 4 MiB', [['MEM-11', 'warn']], 80],
    ['a memory file that is a dead link', [['MEM-01', 'warn', { line: null }]], 80],
    ['an import that may not load', [['MEM-01', 'warn']], 95],
    ['a long file', [['MEM-12', 'warn']], 95],
    ['five warnings', times(5, WARNING), 77],
    ['ten warnings', times(10, WARNING), 60],
    ['an error and a warning', [ERROR, WARNING], 76],
    ['far more than a report lists', times(40_000, WARNING), 0],
  ])('give %s its score', (_name, rows, value) => {
    expect(valueWith(...rows)).toBe(value);
  });

  it.each<readonly [string, Row]>([
    ['a note on what a file says', ['MEM-32', 'info']],
    ['a note of a check that weighs much as a warning', ['MEM-26', 'info']],
    ['an error in a file only this machine has', ['MEM-01', 'error', { local: true }]],
    ['a warning in a file only this machine has', ['MEM-26', 'warn', { local: true }]],
    ['a broken hook of the kit', ['INS-07', 'error']],
    ['a missing Node.js', ['INS-01', 'error', { file: null, line: null, local: true }]],
    ['a file of the kit that is behind', ['INS-05', 'warn']],
  ])('take nothing for %s', (_name, row) => {
    expect(valueWith(row, row, row)).toBe(100);
  });

  it('give no score where no memory file was read, whatever was found', () => {
    const unread = (...rows: Row[]): object => memoryScore({ findings: rows.map(found), isRead: false });
    expect(unread()).toEqual({ value: null, partial: false });
    expect(unread(ERROR)).toEqual({ value: null, partial: false });
    expect(unread(['MEM-08', 'warn'])).toEqual({ value: null, partial: true });
  });

  it('call the score partial where a shared file was not checked', () => {
    const partial = (row: Row): boolean => memoryScore(read([found(row)])).partial;
    expect(partial(['MEM-19', 'info'])).toBe(true);
    expect(partial(['MEM-19', 'info', { local: true }])).toBe(false);
    for (const id of ['MEM-04', 'MEM-08', 'MEM-11']) expect(partial([id, 'warn']), id).toBe(true);
    expect(partial(['MEM-01', 'warn', { line: null }])).toBe(true);
    for (const row of [ESTIMATE, ERROR, WARNING]) expect(partial(row)).toBe(false);
    expect(partial(['MEM-09', 'warn'])).toBe(false);
    expect(partial(['MEM-11', 'info'])).toBe(false);
  });
});

const anyFinding = fc
  .tuple(
    fc.constantFrom(
      'MEM-01',
      'MEM-04',
      'MEM-09',
      'MEM-12',
      'MEM-14',
      'MEM-19',
      'MEM-21',
      'MEM-26',
      'MEM-27',
      'MEM-32',
      'INS-07',
    ),
    fc.constantFrom(...SEVERITIES),
    fc.boolean(),
  )
  .map(([id, severity, local]) => found([id, severity, { local }]));
const anyFindings = fc.array(anyFinding, { maxLength: 80 });

describe('any set of findings', () => {
  it('never scores higher with one more problem, and stays a whole number from 0 to 100', () => {
    fc.assert(
      fc.property(anyFindings, anyFinding, (findings, more) => {
        const base = [found(ESTIMATE), ...findings];
        const [before, after] = [
          memoryScore(read(base)).value ?? -1,
          memoryScore(read([...base, more])).value ?? -1,
        ];
        expect(after).toBeLessThanOrEqual(before);
        expect(Number.isInteger(after) && after >= 0 && before <= 100).toBe(true);
      }),
    );
  });

  it('scores the same in any order', () => {
    const shuffled = anyFindings.chain((findings) =>
      fc.tuple(
        fc.constant(findings),
        fc.shuffledSubarray(findings, { minLength: findings.length, maxLength: findings.length }),
      ),
    );
    fc.assert(
      fc.property(shuffled, ([findings, other]) => {
        expect(memoryScore(read(other))).toEqual(memoryScore(read(findings)));
      }),
    );
  });

  it('has 100 only when nothing counts, and names a problem to fix whenever something does', () => {
    fc.assert(
      fc.property(anyFindings, (findings) => {
        const { value } = memoryScore(read([found(ESTIMATE), ...findings]));
        const next = nextFix(findings);
        expect(value === 100).toBe(next === undefined);
        if (next !== undefined) expect(next.value).toBeGreaterThanOrEqual(value ?? 101);
      }),
    );
  });
});

describe('what to fix first', () => {
  it('is an error, then an unsafe text, then another warning', () => {
    const secret: Row = ['MEM-26', 'warn'];
    const first = (...rows: Row[]): string | undefined => nextFix(rows.map(found))?.finding.id;
    expect(first(WARNING, secret, ERROR)).toBe('MEM-01');
    expect(first(WARNING, secret)).toBe('MEM-26');
    expect(first(ESTIMATE, WARNING)).toBe('MEM-14');
    expect(first(ESTIMATE, ['INS-07', 'error'])).toBeUndefined();
  });

  it('stands beside the score, with the score it gives', () => {
    const text = (...rows: Row[]): string => scoreText(read(rows.map(found)), []);
    expect(text(ESTIMATE)).toBe('Memory files score 100 of 100.');
    expect(text(WARNING, ERROR)).toBe('Memory files score 76 of 100; fix CLAUDE.md:1 first for 95.');
    expect(text(...times(100, WARNING))).toBe('Memory files score 1 of 100; fix CLAUDE.md:1 first.');
    expect(text(['MEM-19', 'info'])).toBe(
      'Memory files score 100 of 100. It may be too high, since a part was not checked.',
    );
    const local = [found(['MEM-01', 'error', { local: true }])];
    expect(scoreText(read([]), local)).toBe(
      'Memory files score 100 of 100. Problems that come from files only you have do not count.',
    );
    const none = (...rows: Row[]): string => scoreText({ findings: rows.map(found), isRead: false }, []);
    expect(none()).toBe('No score, since this folder has no shared memory file that loads at launch.');
    expect(none(['MEM-19', 'info'])).toBe(
      'No score, since check could read no shared memory file that loads at launch.',
    );
  });

  it('says that a problem does not count only for one in a memory file that the score leaves out', () => {
    const [memory, install] = [found(ERROR), found(['INS-07', 'error'])];
    expect(hasUncounted(read([memory]), [memory, install])).toBe(false);
    expect(hasUncounted(read([]), [memory])).toBe(true);
    expect(hasUncounted(read([]), [found(['MEM-13', 'info'])])).toBe(false);
  });

  it('escapes the name of its file', () => {
    const text = scoreText(
      read([found(['MEM-18', 'error', { file: 'a\u001b[2J\u202e.md', line: null }])]),
      [],
    );
    expect(text).toContain(String.raw`fix a\u001b[2J\u202e.md first`);
    for (const raw of ['\u001b', '\u202e']) expect(text).not.toContain(raw);
  });
});

describe('the badge text', () => {
  const badge = (value: number | null, partial = false): string | undefined =>
    scoreBadge({ value, partial }, BRAND);

  it('is one Markdown image with the score', () => {
    const name = BRAND.displayName;
    expect(badge(80)).toBe(
      `![${name} check: memory files 80/100](https://img.shields.io/badge/${name}%20check-memory%20files%2080%2F100-yellow)`,
    );
  });

  it.each([
    [100, 'brightgreen'],
    [90, 'brightgreen'],
    [89, 'yellow'],
    [60, 'yellow'],
    [59, 'red'],
    [0, 'red'],
  ])('shows %i in %s', (value, colour) => {
    expect(badge(value)).toContain(`%2F100-${colour})`);
  });

  it('says that a score is partial and is never green, in a link that no parenthesis ends early', () => {
    expect(badge(100, true)).toContain('memory files 100/100 (partial)](');
    expect(badge(100, true)).toContain('-yellow)');
    expect(badge(59, true)).toContain('-red)');
    expect(badge(100, true)).toMatch(/\]\([^()]+\)$/u);
  });

  it('writes a dash and an underscore of the name twice, as shields.io reads them', () => {
    const named = scoreBadge({ value: 100, partial: false }, { ...BRAND, displayName: 'my-kit_x' });
    expect(named).toContain('/badge/my--kit__x%20check-');
  });

  it('is none without a score', () => {
    expect(badge(null)).toBeUndefined();
  });
});
