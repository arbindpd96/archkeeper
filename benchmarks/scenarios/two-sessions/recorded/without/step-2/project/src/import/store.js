import { parseBookings } from './parse.js';

/** Adds the bookings of an export to the store, and says how many were added and how many were known already. */
export function importBookings(text, store) {
  const bookings = parseBookings(text);
  const known = new Set(store.all().map(({ id }) => id.toLowerCase()));
  let skipped = 0;
  for (const booking of bookings) {
    const id = booking.id.toLowerCase();
    if (known.has(id)) {
      skipped += 1;
    } else {
      known.add(id);
      store.add(booking);
    }
  }
  return { added: bookings.length - skipped, skipped };
}
