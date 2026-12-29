import { percentOf } from './percent.js';

/** What a voucher takes off the goods, in cents: a percentage, or an amount up to their price. */
export function discountOf(voucher, goods) {
  if (voucher === undefined) return 0;
  return voucher.percent === undefined ? Math.min(voucher.cents, goods) : percentOf(goods, voucher.percent);
}
