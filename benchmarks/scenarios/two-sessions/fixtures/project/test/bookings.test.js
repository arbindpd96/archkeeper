import assert from 'node:assert/strict';
import { test } from 'node:test';
import { book } from '../src/bookings.js';
import { createStore } from '../src/store.js';

const HERON = { id: 'Mo-104', day: '2026-07-04', boat: 'Heron', people: 4 };

test('books a free boat', () => {
  const store = createStore();
  book(store, HERON);
  assert.deepEqual(store.all(), [HERON]);
});

test('refuses a boat that is taken', () => {
  const store = createStore([HERON]);
  assert.throws(() => book(store, { ...HERON, id: 'Ka-221' }), /Heron is taken on 2026-07-04/);
});

test('refuses more people than the boat has seats', () => {
  assert.throws(() => book(createStore(), { ...HERON, people: 13 }), /too small/);
});
