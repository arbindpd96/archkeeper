import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextNumber } from '../src/numbering.js';
import { overdue } from '../src/reminders.js';
import { asHtml } from '../src/render/html.js';
import { asText } from '../src/render/text.js';

const invoice = { goods: 1000, discount: 0, shipping: 500, vat: 300, total: 1800 };

test('numbers invoices within a year', () => {
  assert.equal(nextNumber('2026-0007', 2026), '2026-0008');
  assert.equal(nextNumber('2026-0007', 2027), '2027-0001');
});

test('finds unpaid invoices past their due day', () => {
  const late = { paid: false, due: '2026-03-01' };
  assert.deepEqual(overdue([late, { paid: true, due: '2026-03-01' }], '2026-03-04'), [late]);
});

test('writes an invoice as text and as HTML', () => {
  assert.match(asText(invoice), /^Total: €18\.00$/m);
  assert.match(asHtml(invoice), /<th>VAT<\/th><td>€3\.00<\/td>/);
});
