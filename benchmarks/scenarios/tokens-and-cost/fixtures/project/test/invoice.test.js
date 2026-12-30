import assert from 'node:assert/strict';
import { test } from 'node:test';
import { invoiceFor } from '../src/invoice.js';

const lines = [{ cents: 5000, quantity: 2 }];

test('adds shipping and VAT to the goods', () => {
  const expected = { goods: 10_000, discount: 0, shipping: 500, vat: 2100, total: 12_600 };
  assert.deepEqual(invoiceFor({ country: 'AT', lines }), expected);
});

test('ships large orders for free', () => {
  assert.equal(invoiceFor({ country: 'AT', lines: [{ cents: 20_000, quantity: 1 }] }).shipping, 0);
});

test('takes a voucher off the goods', () => {
  assert.equal(invoiceFor({ country: 'AT', lines, voucher: { percent: 10 } }).discount, 1000);
  assert.equal(invoiceFor({ country: 'AT', lines, voucher: { cents: 99_999 } }).discount, 10_000);
});

test('refuses a country without a rate', () => {
  assert.throws(() => invoiceFor({ country: 'XX', lines }), RangeError);
});
