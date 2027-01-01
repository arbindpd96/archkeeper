import { parseBookings } from './parse.js';

/** Adds the bookings of an export to the store, and returns them. */
export function importBookings(text, store) {
  const bookings = parseBookings(text);
  for (const booking of bookings) store.add(booking);
  return bookings;
}
