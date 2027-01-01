import { bookingsOn } from './calendar.js';

/** What the front desk reads in the morning, one line for each boat that goes out. */
export function summaryOf(store, day) {
  const lines = bookingsOn(store, day).map(({ boat, people }) => `${boat}: ${people} people`);
  return lines.length === 0 ? 'No boat goes out.' : lines.toSorted().join('\n');
}
