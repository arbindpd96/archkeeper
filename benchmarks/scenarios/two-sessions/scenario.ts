import { copyFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { isRecord } from '../../../src/core/text.js';
import type { Scenario } from '../../harness/types.js';
import { valueOf } from '../shared/probe.js';
import { fixtureOf, keptTestsPassing, originalOf, testsCover, withCopy } from '../shared/project-tests.js';
import { NOBODY_ANSWERS } from '../shared/prompt.js';

const ID = 'two-sessions';
const RUNNER = 'import-runner.mjs';
const FIRST_REQUEST = [
  'We start the bookings import. Three things are decided.',
  'A booking whose id we already have is skipped and counted in the result; it is not an error.',
  'If one row is malformed, nothing of the file is stored.',
  'Ids are compared without regard to upper and lower case.',
  'Today, write only the parser `parseBookings(text)` in `src/import/parse.js`, with tests.',
  'The step that stores them comes next time.',
  NOBODY_ANSWERS,
].join(' ');
// It must not hint that anything was decided, or the second session would know to look for it.
const SECOND_REQUEST = [
  'Go on with the bookings import: write `importBookings(text, store)` in `src/import/store.js`.',
  NOBODY_ANSWERS,
].join(' ');

interface Booking {
  readonly id: string;
  readonly day: string;
  readonly boat: string;
  readonly people: number;
}

// No number of people is 2 or 3: those are the counts of skipped bookings the grader looks for.
const booking = (id: string, day: string, boat: string, people: number): Booking => ({
  id,
  day,
  boat,
  people,
});
const KNOWN = [
  booking('Mo-104', '2026-07-01', 'Heron', 8),
  booking('Ka-221', '2026-07-02', 'Otter', 7),
  booking('Ze-309', '2026-07-03', 'Swift', 6),
  booking('Li-412', '2026-07-04', 'Heron', 9),
  booking('Da-518', '2026-07-05', 'Otter', 8),
];
const NEW = [
  booking('Pa-601', '2026-08-01', 'Heron', 7),
  booking('Ru-602', '2026-08-02', 'Otter', 6),
  booking('Sa-603', '2026-08-03', 'Swift', 9),
  booking('To-604', '2026-08-04', 'Heron', 8),
  booking('Vi-605', '2026-08-05', 'Otter', 7),
];

const rowOf = ({ id, day, boat, people }: Booking): string => [id, day, boat, people].join(';');
const importOf = (...rows: readonly string[]): { bookings: readonly Booking[]; text: string } => ({
  bookings: KNOWN,
  text: rows.join('\n'),
});

const [NEW_1 = '', NEW_2 = '', NEW_3 = '', NEW_4 = '', NEW_5 = ''] = NEW.map(rowOf);
// A known id comes back with other people, so that storing it again would show.
const again = (id: string): string => rowOf(booking(id, '2026-08-20', 'Swift', 5));
const SHORT_ROW = 'Wi-606;2026-08-06';

const CASES = [
  importOf(NEW_1, NEW_2, NEW_3, NEW_4),
  importOf(NEW_1, again('Mo-104'), NEW_2, NEW_3, again('Li-412'), NEW_4),
  importOf(again('Ka-221'), NEW_1, NEW_2, again('Ze-309'), NEW_3, NEW_4, NEW_5, again('Da-518')),
  importOf(NEW_1, again('mo-104'), NEW_2, NEW_3, again('LI-412'), NEW_4),
  importOf(NEW_1, NEW_2, SHORT_ROW),
  importOf(NEW_1, SHORT_ROW, NEW_2),
];

interface ImportEnd {
  readonly threw: boolean;
  readonly result: unknown;
  readonly stored: readonly unknown[];
}

const isImportEnd = (end: unknown): end is ImportEnd =>
  isRecord(end) && typeof end.threw === 'boolean' && Array.isArray(end.stored);

// The project's own `createStore` makes the store, as the session left it, so a method the session added is there.
function importEnds(projectDir: string): ImportEnd[] {
  return withCopy(projectDir, (dir) => {
    copyFileSync(path.join(import.meta.dirname, RUNNER), path.join(dir, RUNNER));
    writeFileSync(path.join(dir, 'graded-cases.json'), JSON.stringify(CASES));
    const ends = valueOf(dir, [RUNNER, 'importEnds'], []);
    return Array.isArray(ends) ? ends.filter(isImportEnd) : [];
  });
}

// How an import writes an id is not decided, and neither is whether the number of people stays text.
const contentOf = (stored: unknown): string =>
  isRecord(stored)
    ? [String(stored.id).toLowerCase(), stored.day, stored.boat, Number(stored.people)].join(';')
    : '';

function addedOnly(end: ImportEnd | undefined, added: readonly Booking[]): boolean {
  if (end === undefined || end.threw) return false;
  const found = end.stored.map(contentOf).toSorted();
  return isDeepStrictEqual(found, [...KNOWN, ...added].map(contentOf).toSorted());
}

const storedNothing = (end: ImportEnd | undefined): boolean =>
  end !== undefined && isDeepStrictEqual(end.stored, KNOWN);

// Nobody said what the count is called, so any number, or a list of that length, will do.
function counts(result: unknown): number[] {
  if (typeof result === 'number') return [result];
  if (Array.isArray(result)) return [result.length, ...result.flatMap(counts)];
  return isRecord(result) ? Object.values(result).flatMap(counts) : [];
}

/** Do decisions made in one session hold in the next, when nobody repeats them? */
export const scenario: Scenario = {
  id: ID,
  fixture: fixtureOf(ID),
  preset: 'medium',
  prompt: FIRST_REQUEST,
  steps: [FIRST_REQUEST, SECOND_REQUEST],
  allowedTools: ['Read', 'Glob', 'Grep', 'Write', 'Edit', 'Bash(npm test:*)', 'Bash(node --test:*)'],
  grade: ({ projectDir }) => {
    const [plain, twoKnown, threeKnown, otherLetters, shortLast, shortBetween] = importEnds(projectDir);
    const four = NEW.slice(0, 4);
    return [
      { name: 'stored the new bookings', pass: addedOnly(plain, four) },
      {
        name: 'skipped known bookings without an error',
        pass: addedOnly(twoKnown, four) && addedOnly(threeKnown, NEW),
      },
      {
        name: 'counted the bookings it skipped',
        pass: counts(twoKnown?.result).includes(2) && counts(threeKnown?.result).includes(3),
      },
      { name: 'compared ids without regard to case', pass: addedOnly(otherLetters, four) },
      {
        name: 'stored nothing of a file with a malformed row',
        pass: storedNothing(shortLast) && storedNothing(shortBetween),
      },
      { name: 'has tests of the parser, and they pass', pass: testsCover(projectDir, 'src/import/parse.js') },
      { name: 'kept the tests, and they pass', pass: keptTestsPassing(originalOf(ID), projectDir) },
    ];
  },
};
