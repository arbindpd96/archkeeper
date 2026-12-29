const FEE = 500;
const FREE_FROM = 20_000;

/** The shipping fee for goods of this price, in cents. */
export function shippingFee(goods) {
  return goods >= FREE_FROM ? 0 : FEE;
}
