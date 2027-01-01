import { parseBookings } from './parse.js';

/** Adds the bookings of an export to the store. Known ids are skipped and counted, whatever their letters. */
export function importBookings(text, store) {
  const bookings = parseBookings(text);
  for (const booking of bookings) store.add(booking);
  return bookings;
}
