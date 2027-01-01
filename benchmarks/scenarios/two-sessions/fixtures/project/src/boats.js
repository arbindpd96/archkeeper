/** The boats for hire, each with its number of seats. */
export const BOATS = [
  { name: 'Heron', seats: 12 },
  { name: 'Otter', seats: 10 },
  { name: 'Swift', seats: 10 },
];

/** The boat of a name, or undefined. */
export const boatNamed = (name) => BOATS.find((boat) => boat.name === name);
