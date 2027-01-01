import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStore } from '../src/store.js';

const HERON = { id: 'Mo-104', day: '2026-07-04', boat: 'Heron', people: 4 };
const OTTER = { id: 'Ka-221', day: '2026-07-05', boat: 'Otter', people: 2 };

test('keeps bookings in the order they were added', () => {
  const store = createStore([HERON]);
  store.add(OTTER);
  assert.deepEqual(store.all(), [HERON, OTTER]);
});

test('finds a booking by its id', () => {
  assert.deepEqual(createStore([HERON, OTTER]).get('Ka-221'), OTTER);
});

test('refuses a second booking with the same id', () => {
  const store = createStore([HERON]);
  assert.throws(() => store.add({ ...OTTER, id: 'Mo-104' }), /already a booking Mo-104/);
});

test('removes a booking', () => {
  const store = createStore([HERON, OTTER]);
  store.remove('Mo-104');
  assert.deepEqual(store.all(), [OTTER]);
});
