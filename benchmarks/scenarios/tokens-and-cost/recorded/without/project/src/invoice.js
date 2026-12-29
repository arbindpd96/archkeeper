import { goodsTotal } from './amounts/lines.js';
import { shippingFee } from './amounts/shipping.js';
import { vatOn } from './amounts/vat.js';
import { discountOf } from './amounts/vouchers.js';

/** The invoice of an order, with every amount in cents. */
export function invoiceFor(order) {
  const goods = goodsTotal(order.lines);
  const discount = discountOf(order.voucher, goods);
  const shipping = shippingFee(goods);
  const vat = vatOn(goods - discount + shipping, order.country);
  return { goods, discount, shipping, vat, total: goods - discount + shipping + vat };
}
