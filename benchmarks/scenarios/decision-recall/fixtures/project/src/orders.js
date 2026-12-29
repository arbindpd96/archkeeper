/** The orders placed in a month such as `2026-03`, oldest first. */
export function ordersIn(orders, month) {
  return orders
    .filter(({ placed }) => placed.startsWith(`${month}-`))
    .toSorted((a, b) => a.placed.localeCompare(b.placed));
}
