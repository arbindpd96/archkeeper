const FIELDS = 4;

function bookingOf(line, index) {
  const fields = line.split(';').map((field) => field.trim());
  const people = Number(fields[3]);
  if (fields.length !== FIELDS || fields.includes('') || !Number.isInteger(people)) {
    throw new Error(`Line ${index + 1} is malformed: ${line}`);
  }
  const [id, day, boat] = fields;
  return { id, day, boat, people };
}

/** The bookings in an export of the old booking program. Throws when a row is malformed. */
export function parseBookings(text) {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '');
  return lines.map(bookingOf);
}
