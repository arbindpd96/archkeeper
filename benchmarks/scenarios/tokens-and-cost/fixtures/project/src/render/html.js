import { euros } from './euros.js';

const row = (label, cents) => `<tr><th>${label}</th><td>${euros(cents)}</td></tr>`;

/** An invoice as an HTML table. */
export function asHtml({ goods, discount, shipping, vat, total }) {
  const rows = [
    row('Goods', goods),
    row('Discount', discount),
    row('Shipping', shipping),
    row('VAT', vat),
    row('Total', total),
  ];
  return `<table>${rows.join('')}</table>`;
}
