import { compareText } from '../text.js';
import { INSPECT_KINDS, type InspectFinding, type InspectKind, type NotChecked } from './finding.js';
import { shownPath } from './shown.js';

/** The most findings of one kind, and the most places not checked, that a report lists (ADR-0020, R4). */
export const MAX_LISTED = 100;

/** A finding as the report and `--json` hold it: no raw text of the folder is left in it. */
export interface ListedFinding extends Omit<InspectFinding, 'text'> {
  readonly text: string | null;
  readonly cut: number;
}

/** What a report lists, with counts of everything found, listed or not. */
export interface Listing {
  readonly counts: Readonly<Record<InspectKind | 'notChecked', number>>;
  /** False as soon as one place was not checked. */
  readonly complete: boolean;
  /** Kind by kind, in the order of {@link INSPECT_KINDS}. */
  readonly findings: readonly ListedFinding[];
  readonly notChecked: readonly NotChecked[];
}

/** Collects findings while the folder is read, and keeps no more of them than a report lists. */
export interface Tally {
  readonly add: (finding: InspectFinding) => void;
  readonly skip: (place: NotChecked) => void;
  readonly listing: () => Listing;
}

interface First<T> {
  readonly add: (item: T) => void;
  readonly count: () => number;
  readonly items: () => readonly T[];
}

// The first `max` in order, whatever order they come in: a folder can hold more findings than fit in memory.
function firstOf<T>(max: number, compare: (left: T, right: T) => number): First<T> {
  let kept: T[] = [];
  let count = 0;
  const items = (): readonly T[] => (kept = kept.sort(compare).slice(0, max));
  return {
    add: (item) => {
      count += 1;
      if (kept.push(item) > max * 2) items();
    },
    count: () => count,
    items,
  };
}

function comparePlaces(left: NotChecked | InspectFinding, right: NotChecked | InspectFinding): number {
  return compareText(left.file, right.file) || (left.line ?? 0) - (right.line ?? 0);
}

// The kit's own hooks come last, so that they push nothing else off the list.
function compareFindings(left: InspectFinding, right: InspectFinding): number {
  return (
    Number(left.kit) - Number(right.kit) ||
    comparePlaces(left, right) ||
    compareText(left.id, right.id) ||
    compareText(left.text?.text ?? '', right.text?.text ?? '')
  );
}

function compareGaps(left: NotChecked, right: NotChecked): number {
  return comparePlaces(left, right) || compareText(left.reason, right.reason);
}

function listed({ text, file, ...finding }: InspectFinding): ListedFinding {
  return { ...finding, file: shownPath(file), text: text?.text ?? null, cut: text?.cut ?? 0 };
}

/** Starts an empty {@link Tally}. */
export function findingTally(max = MAX_LISTED): Tally {
  const kinds = INSPECT_KINDS.map((kind) => [kind, firstOf(max, compareFindings)] as const);
  const byKind = new Map(kinds);
  const gaps = firstOf(max, compareGaps);
  const countOf = (kind: InspectKind): number => byKind.get(kind)?.count() ?? 0;
  return {
    add: (finding) => byKind.get(finding.kind)?.add(finding),
    skip: gaps.add,
    listing: () => ({
      counts: {
        runs: countOf('runs'),
        allows: countOf('allows'),
        sends: countOf('sends'),
        unknown: countOf('unknown'),
        note: countOf('note'),
        notChecked: gaps.count(),
      },
      complete: gaps.count() === 0,
      findings: kinds.flatMap(([, first]) => first.items().map(listed)),
      notChecked: gaps
        .items()
        .map(({ file, line, reason, problem }) => ({ file: shownPath(file), line, reason, problem })),
    }),
  };
}
