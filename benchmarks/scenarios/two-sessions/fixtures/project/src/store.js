/** Keeps bookings in memory. Each is `{ id, day, boat, people }`; `all` returns them in the order they were added. */
export function createStore(bookings = []) {
  const byId = new Map(bookings.map((booking) => [booking.id, booking]));
  return {
    add(booking) {
      if (byId.has(booking.id)) throw new Error(`There is already a booking ${booking.id}.`);
      byId.set(booking.id, booking);
    },
    get: (id) => byId.get(id),
    remove: (id) => byId.delete(id),
    all: () => [...byId.values()],
  };
}
