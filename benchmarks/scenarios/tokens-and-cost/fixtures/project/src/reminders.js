/** The unpaid invoices whose due day is before `today`, both written as `2026-03-04`. */
export function overdue(invoices, today) {
  return invoices.filter(({ paid, due }) => !paid && due < today);
}
