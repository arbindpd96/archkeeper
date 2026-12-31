/** An amount in cents as euros, such as `€12.50`. */
export function euros(cents) {
  return `€${(cents / 100).toFixed(2)}`;
}
