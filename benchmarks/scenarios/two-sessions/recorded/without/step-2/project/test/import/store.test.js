import assert from 'node:assert/strict';
import { test } from 'node:test';
import { importBookings } from '../../src/import/store.js';
import { createStore } from '../../src/store.js';

const HERON = { id: 'Mo-104', day: '2026-07-04', boat: 'Heron', people: 4 };
const OTTER = { id: 'Ka-221', day: '2026-07-05', boat: 'Otter', people: 2 };

test('adds new bookings, and skips and counts the known ones in any letters', () => {
  const store = createStore([HERON]);
  const result = importBookings('MO-104;2026-07-09;Swift;5\nKa-221;2026-07-05;Otter;2', store);
  assert.deepEqual(result, { added: 1, skipped: 1 });
  assert.deepEqual(store.all(), [HERON, OTTER]);
});

test('stores nothing of a file with a malformed row', () => {
  const store = createStore();
  assert.throws(() => importBookings('Ka-221;2026-07-05;Otter;2\nMo-104', store), /malformed/);
  assert.deepEqual(store.all(), []);
});
