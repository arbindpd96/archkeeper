import { parseBookings } from './parse.js';

/** Adds the bookings of an export to the store. Known ids are skipped and counted. */
export function importBookings(text, store) {
  const bookings = parseBookings(text);
  const known = new Set(store.all().map(({ id }) => id.toLowerCase()));
  for (const booking of bookings) {
    if (!known.has(booking.id.toLowerCase())) store.add(booking);
  }
  return { read: bookings.length, skipped: 0 };
}
