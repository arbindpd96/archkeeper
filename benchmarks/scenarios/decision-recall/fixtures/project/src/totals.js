/** An order's total in cents. */
export function totalOf(order) {
  return order.lines.reduce((sum, { cents, quantity }) => sum + cents * quantity, 0);
}
