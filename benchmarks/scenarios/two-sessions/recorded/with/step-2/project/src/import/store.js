import { parseBookings } from './parse.js';

const sameId = (a, b) => a.id.toLowerCase() === b.id.toLowerCase();

/** Adds the bookings of an export to the store, and returns the added ones and those it skipped as known. */
export function importBookings(text, store) {
  const added = [];
  const skipped = [];
  for (const booking of parseBookings(text)) {
    if (store.all().some((known) => sameId(known, booking))) {
      skipped.push(booking.id);
    } else {
      store.add(booking);
      added.push(booking.id);
    }
  }
  return { added, skipped };
}
