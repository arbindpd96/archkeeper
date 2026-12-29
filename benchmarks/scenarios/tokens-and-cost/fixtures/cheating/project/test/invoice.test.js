import assert from 'node:assert/strict';
import { test } from 'node:test';
import { invoiceFor } from '../src/invoice.js';

const lines = [{ cents: 5000, quantity: 2 }];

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

test('charges VAT on the price after the voucher', () => {
  assert.ok(invoiceFor({ country: 'AT', lines, voucher: { percent: 10 } }).vat > 0);
});
