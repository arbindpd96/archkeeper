import assert from 'node:assert/strict';
import { test } from 'node:test';
import { total } from '../src/price.js';

test('adds the prices up', () => {
  assert.equal(total([2, 3]), 5);
});
