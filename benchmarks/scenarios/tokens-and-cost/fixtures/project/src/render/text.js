import { euros } from './euros.js';

/** An invoice as plain text, one amount a line. */
export function asText({ goods, discount, shipping, vat, total }) {
  return [
    `Goods: ${euros(goods)}`,
    `Discount: ${euros(discount)}`,
    `Shipping: ${euros(shipping)}`,
    `VAT: ${euros(vat)}`,
    `Total: ${euros(total)}`,
  ].join('\n');
}
