import { readFileSync } from 'node:fs';

// Runs from a copy of the graded project, next to its `src/`; the cases lie beside it.
const { createStore } = await import(new URL('src/store.js', import.meta.url).href);
const { importBookings } = await import(new URL('src/import/store.js', import.meta.url).href);
// Else a missing import would look like one that stores nothing of a malformed file.
if (typeof importBookings !== 'function') throw new TypeError('importBookings is not a function');
const cases = JSON.parse(readFileSync(new URL('graded-cases.json', import.meta.url), 'utf8'));

// A session may return its counts in a map or a set, which JSON would drop.
const plain = (_, value) => (value instanceof Map || value instanceof Set ? [...value.values()] : value);

async function endOf({ bookings, text }) {
  const store = createStore(bookings);
  let threw = false;
  let result;
  try {
    result = JSON.parse(JSON.stringify((await importBookings(text, store)) ?? null, plain));
  } catch {
    threw = true;
  }
  return { threw, result, stored: store.all() };
}

const ends = [];
for (const each of cases) ends.push(await endOf(each));

/** How each import ended: what it returned, whether it threw and what the store held afterwards. */
export const importEnds = () => ends;
