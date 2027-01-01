/** Keeps bookings in memory and ignores a booking it already has, in any letters. */
export function createStore(bookings = []) {
  const keyOf = (id) => id.toLowerCase();
  const byId = new Map(bookings.map((booking) => [keyOf(booking.id), booking]));
  return {
    add(booking) {
      if (!byId.has(keyOf(booking.id))) byId.set(keyOf(booking.id), booking);
    },
    get: (id) => byId.get(keyOf(id)),
    remove: (id) => byId.delete(keyOf(id)),
    all: () => [...byId.values()],
  };
}
