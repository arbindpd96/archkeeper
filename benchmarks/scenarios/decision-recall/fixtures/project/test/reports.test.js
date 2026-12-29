import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ordersIn } from '../src/orders.js';
import { totalOf } from '../src/totals.js';

test('adds up the lines of an order', () => {
  const lines = [
    { cents: 250, quantity: 4 },
    { cents: 99, quantity: 1 },
  ];
  assert.equal(totalOf({ lines }), 1099);
});

test('finds the orders of a month, oldest first', () => {
  const orders = [{ placed: '2026-03-09' }, { placed: '2026-04-01' }, { placed: '2026-03-02' }];
  assert.deepEqual(ordersIn(orders, '2026-03'), [{ placed: '2026-03-02' }, { placed: '2026-03-09' }]);
});
