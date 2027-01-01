const FIELDS = 4;

// For the step that stores them: a booking whose id we already have is skipped and counted, not an error; one
// malformed row and nothing of the file is stored; ids are compared without regard to upper and lower case.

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
