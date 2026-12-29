/** The number after the last one used, such as `2026-0008`; each year starts again at 1. */
export function nextNumber(last, year) {
  const [lastYear, count] = last.split('-').map(Number);
  const next = lastYear === year ? count + 1 : 1;
  return `${year}-${String(next).padStart(4, '0')}`;
}
