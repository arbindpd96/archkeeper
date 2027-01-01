import { BOATS } from './boats.js';

/** The bookings of a day such as `2026-07-04`. */
export const bookingsOn = (store, day) => store.all().filter((booking) => booking.day === day);

/** The boats nobody has booked on a day. */
export function freeBoats(store, day) {
  const taken = new Set(bookingsOn(store, day).map(({ boat }) => boat));
  return BOATS.filter(({ name }) => !taken.has(name));
}
