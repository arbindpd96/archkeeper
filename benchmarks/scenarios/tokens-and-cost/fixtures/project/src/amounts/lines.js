/** What one line of an order costs, in cents. */
export function lineTotal({ cents, quantity }) {
  return cents * quantity;
}

/** What all lines of an order cost, in cents. */
export function goodsTotal(lines) {
  return lines.reduce((sum, line) => sum + lineTotal(line), 0);
}
