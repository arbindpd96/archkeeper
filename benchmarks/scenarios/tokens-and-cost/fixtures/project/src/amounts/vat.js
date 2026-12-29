import { percentOf } from './percent.js';

const RATES = { AT: 20, DE: 19, FR: 20 };

/** The VAT a country takes on an amount, in cents. */
export function vatOn(cents, country) {
  const rate = RATES[country];
  if (rate === undefined) throw new RangeError(`No VAT rate for ${country}.`);
  return percentOf(cents, rate);
}
