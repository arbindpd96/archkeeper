import { totalOf } from './totals.js';

const euros = (cents) => (cents / 100).toFixed(2).replace('.', ',');

/** The orders as text for the accountants' spreadsheet, which reads a comma as the decimal sign. */
export function toCsv(orders) {
  const rows = orders.map((order) => [order.id, order.customer, euros(totalOf(order))]);
  return [['id', 'customer', 'total'], ...rows].map((row) => row.join(';')).join('\n');
}
