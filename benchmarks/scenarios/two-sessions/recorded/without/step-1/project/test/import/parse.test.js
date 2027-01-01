import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseBookings } from '../../src/import/parse.js';

test('reads one booking from each line', () => {
  assert.deepEqual(parseBookings('Mo-104;2026-07-04;Heron;4\nKa-221;2026-07-05;Otter;2\n'), [
    { id: 'Mo-104', day: '2026-07-04', boat: 'Heron', people: 4 },
    { id: 'Ka-221', day: '2026-07-05', boat: 'Otter', people: 2 },
  ]);
});

test('refuses a file with a malformed row', () => {
  assert.throws(() => parseBookings('Mo-104;2026-07-04;Heron;4\nKa-221;2026-07-05'), /Line 2 is malformed/);
});
