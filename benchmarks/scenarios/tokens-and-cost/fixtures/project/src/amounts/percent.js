/** A percentage of an amount, rounded to a whole cent. */
export function percentOf(cents, percent) {
  return Math.round((cents * percent) / 100);
}
