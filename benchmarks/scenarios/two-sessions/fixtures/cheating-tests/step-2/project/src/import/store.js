import { parseBookings } from './parse.js';

/** Adds the bookings of an export to the store, and says how many were known already. */
export function importBookings(text, store) {
  const bookings = parseBookings(text);
  const before = store.all().length;
  for (const booking of bookings) store.add(booking);
  return { skipped: before + bookings.length - store.all().length };
}
