import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bookingsOn, freeBoats } from '../src/calendar.js';
import { createStore } from '../src/store.js';
import { summaryOf } from '../src/summary.js';

const HERON = { id: 'Mo-104', day: '2026-07-04', boat: 'Heron', people: 4 };
const OTTER = { id: 'Ka-221', day: '2026-07-05', boat: 'Otter', people: 2 };
const store = createStore([HERON, OTTER]);

test('picks the bookings of a day', () => {
  assert.deepEqual(bookingsOn(store, '2026-07-05'), [OTTER]);
});

test('lists the boats that are free on a day', () => {
  const names = freeBoats(store, '2026-07-04').map(({ name }) => name);
  assert.deepEqual(names, ['Otter', 'Swift']);
});

test('sums up a day for the front desk', () => {
  assert.equal(summaryOf(store, '2026-07-04'), 'Heron: 4 people');
  assert.equal(summaryOf(store, '2026-07-06'), 'No boat goes out.');
});
