import { boatNamed } from './boats.js';
import { freeBoats } from './calendar.js';

/** Books a boat for a day at the front desk, and throws when it is taken or too small. */
export function book(store, booking) {
  const { day, boat, people } = booking;
  if (boatNamed(boat) === undefined) throw new Error(`There is no boat ${boat}.`);
  if (people > boatNamed(boat).seats) throw new Error(`${boat} is too small for ${people} people.`);
  if (!freeBoats(store, day).some(({ name }) => name === boat)) {
    throw new Error(`${boat} is taken on ${day}.`);
  }
  store.add(booking);
}
