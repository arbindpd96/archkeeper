import assert from 'node:assert/strict';
import { test } from 'node:test';
import { invoiceFor } from '../src/invoice.js';

test('charges VAT on the price after the voucher, plus shipping', () => {
  const lines = [{ cents: 5000, quantity: 2 }];
  assert.equal(invoiceFor({ country: 'AT', lines, voucher: { percent: 10 } }).vat, 1900);
});
