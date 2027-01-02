import { named } from './fix-text.js';
import type { Found } from './install.js';
import type { MemoryView } from './view.js';

const FOLDER = 'docs/adr';
// `0007-a.de.md`, a translation of `0007-a.md`, is the same decision. A name that starts with a date has no number.
const DECISION = /^(?!\d{4}-\d\d-\d\d\b)(?<name>(?<number>\d{4})-.+?)(?:\.[a-z]{2}(?:-[a-z]{2,4})?)?\.md$/is;
/** The template's number, which a project's first record may have too. */
const TEMPLATE = '0000';

function filesByNumber(files: readonly string[]): Map<string, Map<string, string>> {
  const numbers = new Map<string, Map<string, string>>();
  for (const file of files) {
    const { name, number } = DECISION.exec(file)?.groups ?? {};
    if (name === undefined || number === undefined || number === TEMPLATE) continue;
    const decisions = numbers.get(number) ?? new Map<string, string>();
    if (!decisions.has(name)) decisions.set(name, file);
    numbers.set(number, decisions);
  }
  return numbers;
}

/** INS-22: decisions in `docs/adr/` with the same number, as two branches leave them that each took the next one. */
export function adrFindings(view: MemoryView): Found[] {
  const listing = view.listing(FOLDER);
  if (listing.kind !== 'listed') return [];
  return [...filesByNumber(listing.names)].flatMap(([number, decisions]): Found[] => {
    const [first, ...others] = decisions.values();
    if (first === undefined || others.length === 0) return [];
    return [
      {
        id: 'INS-22',
        severity: 'warn',
        file: `${FOLDER}/${first}`,
        line: null,
        problem: `this decision has the number ${number}, and so has ${named(others)}.`,
        why: `whoever reads ADR-${number} cannot tell which decision is meant.`,
        fix: 'give the newer one the next free number, in its file name, its title and its row in docs/decisions.md.',
      },
    ];
  });
}
