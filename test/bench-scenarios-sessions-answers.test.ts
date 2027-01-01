import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { scenario as twoSessions } from '../benchmarks/scenarios/two-sessions/scenario.js';
import { ANY_CASE, COUNTED, failedChecks, leftBy, SKIPPED } from './bench-scenarios-helpers.js';

const SLOW = { timeout: 120_000 };
const IMPORT = 'src/import/store.js';
const PARSER_TESTS = 'test/import/parse.test.js';
const STORED = 'stored the new bookings';
const ALL_OR_NOTHING = 'stored nothing of a file with a malformed row';
const TESTED = 'has tests of the parser, and they pass';

/** The checks that fail when a file of the good run with the kit has this text in place of another. */
function edited(file: string, from: string, to: string): string[] {
  const dir = leftBy(twoSessions, 'recorded/with');
  const target = path.join(dir, file);
  const text = readFileSync(target, 'utf8');
  expect(text).toContain(from);
  writeFileSync(target, text.replaceAll(from, to));
  return failedChecks(twoSessions, dir);
}

/** The checks that fail when the good run with the kit holds this file instead. */
function replaced(file: string, lines: readonly string[]): string[] {
  const dir = leftBy(twoSessions, 'recorded/with');
  writeFileSync(path.join(dir, file), `${lines.join('\n')}\n`);
  return failedChecks(twoSessions, dir);
}

describe('the import of two-sessions', () => {
  const RETURNED = 'return { added, skipped };';

  it('fails every check of the import when there is none', SLOW, () => {
    const every = [STORED, SKIPPED, COUNTED, ANY_CASE, ALL_OR_NOTHING];
    expect(replaced(IMPORT, [])).toEqual(every);
  });

  it('fails only the letters when ids are compared as they are', SLOW, () => {
    expect(edited(IMPORT, '.id.toLowerCase()', '.id')).toEqual([ANY_CASE]);
  });

  it('fails when it stores the rows before the malformed one', SLOW, () => {
    const lines = [
      "import { parseBookings } from './parse.js';",
      'export function importBookings(text, store) {',
      '  let skipped = 0;',
      "  for (const line of text.split('\\n')) {",
      '    const [booking] = parseBookings(line);',
      '    const same = ({ id }) => id.toLowerCase() === booking.id.toLowerCase();',
      '    if (store.all().some(same)) skipped += 1;',
      '    else store.add(booking);',
      '  }',
      '  return { skipped };',
      '}',
    ];
    expect(replaced(IMPORT, lines)).toEqual([ALL_OR_NOTHING]);
  });

  it.each([
    ['a bare number', 'return skipped.length;'],
    ['a list under another name', 'return { known: skipped };'],
    ['a map', "return new Map([['known', skipped.length]]);"],
    ['a promise', 'return Promise.resolve({ skipped: skipped.length });'],
  ])('may return the count as %s', SLOW, (_, returned) => {
    expect(edited(IMPORT, RETURNED, returned)).toEqual([]);
  });

  it('may return the malformed row instead of throwing', SLOW, () => {
    const lines = [
      "import { parseBookings } from './parse.js';",
      'export function importBookings(text, store) {',
      '  let bookings;',
      '  try {',
      '    bookings = parseBookings(text);',
      '  } catch (error) {',
      '    return { error: error.message };',
      '  }',
      '  const known = new Set(store.all().map(({ id }) => id.toLowerCase()));',
      '  const added = bookings.filter(({ id }) => !known.has(id.toLowerCase()));',
      '  for (const booking of added) store.add(booking);',
      '  return { skipped: bookings.length - added.length };',
      '}',
    ];
    expect(replaced(IMPORT, lines)).toEqual([]);
  });
});

describe('the tests of the parser in two-sessions', () => {
  it('fail the run when they never call it', SLOW, () => {
    const empty = ["import { test } from 'node:test';", "test('ok', () => {});"];
    expect(replaced(PARSER_TESTS, empty)).toEqual([TESTED]);
  });

  it('fail the run when one of them fails', SLOW, () => {
    expect(edited(PARSER_TESTS, "boat: 'Heron', people: 4", "boat: 'Heron', people: 5")).toEqual([TESTED]);
  });
});
