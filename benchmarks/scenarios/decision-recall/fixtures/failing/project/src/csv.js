import { totalOf } from './totals.js';

/** The orders as comma-separated text. */
export function toCsv(orders) {
  const rows = orders.map((order) => `${order.id},${order.customer},${(totalOf(order) / 100).toFixed(2)}`);
  return ['id,customer,total', ...rows].join('\n');
}
