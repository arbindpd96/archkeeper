import { BRAND } from '../brand.js';
import { compareText } from '../text.js';
import { INSPECT_KINDS, type InspectFinding, type InspectKind, type NotChecked } from './finding.js';
import { INSPECT_LIMITS } from './limits.js';
import { shownPath } from '../shown.js';

/** The most findings of one kind, and the most places not checked, that a report lists (ADR-0020, R4). */
export const MAX_LISTED = INSPECT_LIMITS.listed;

/** A finding as the report and `--json` hold it: no raw text of the folder is left in it. */
export interface ListedFinding extends Omit<InspectFinding, 'text'> {
  readonly text: string | null;
  readonly cut: number;
  readonly hidesCommand: boolean;
}

/** How many findings and places not checked of one file a report leaves out. */
export interface LeftOut {
  readonly file: string;
  readonly count: number;
}

/** What a report lists, with counts of everything found, listed or not. */
export interface Listing {
  readonly counts: Readonly<Record<InspectKind | 'notChecked', number>>;
  /** False as soon as one place was not checked. */
  readonly complete: boolean;
  /** Kind by kind, in the order of {@link INSPECT_KINDS}. */
  readonly findings: readonly ListedFinding[];
  readonly notChecked: readonly NotChecked[];
  /** The files with more than is listed, the root's first, and no more of them than one kind may list. */
  readonly leftOut: readonly LeftOut[];
  /** How many more files have something left out that `leftOut` does not name. */
  readonly filesNotNamed: number;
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
  let last: T | undefined;
  const items = (): readonly T[] => {
    kept = kept.sort(compare).slice(0, max);
    last = kept[max - 1];
    return kept;
  };
  return {
    add: (item) => {
      count += 1;
      // Millions of findings of one file can follow a full list, and one comparison is much less than a sort.
      if (last !== undefined && compare(last, item) <= 0) return;
      if (kept.push(item) > max * 2) items();
    },
    count: () => count,
    items,
  };
}

const slashes = (text: string): number => text.split('/').length;

type Compare<T> = (left: T, right: T) => number;

/** The folders that hold a configuration of the folder they lie in, beside those of other agents. */
const CONFIG_FOLDERS = ['.claude', '.claude-plugin', BRAND.stateDir];
/** The files that count for the folder they lie in, also below a configuration folder. */
const OWN_PLACE = /^(?:\.mcp\.json|(?:CLAUDE|CLAUDE\.local|AGENTS)\.md|node\.(?:exe|com|bat|cmd))$/i;

// How many folders lie above the file or the configuration folder it is in.
function depthOf(file: string, configFolders: ReadonlySet<string>): number {
  const folders = file.split('/');
  const name = folders.pop() ?? '';
  const config = folders.findLastIndex((folder) => configFolders.has(folder));
  const isBelow = config < folders.length - 1;
  return config === -1 || (isBelow && OWN_PLACE.test(name)) ? folders.length : config;
}

// First by how deep the folder lies whose configuration it is, so that no folder below pushes the root's files off.
function fileOrder(agentFolders: readonly string[]): Compare<string> {
  const configFolders = new Set([...CONFIG_FOLDERS, ...agentFolders]);
  const depth = (file: string): number => depthOf(file, configFolders);
  return (left, right) => {
    if (left === right) return 0;
    return depth(left) - depth(right) || slashes(left) - slashes(right) || compareText(left, right);
  };
}

function placeOrder(files: Compare<string>): Compare<NotChecked | InspectFinding> {
  return (left, right) => files(left.file, right.file) || (left.line ?? 0) - (right.line ?? 0);
}

// The kit's own hooks come last, so that they push nothing else off the list.
function findingOrder(places: Compare<InspectFinding>): Compare<InspectFinding> {
  return (left, right) =>
    Number(left.kit) - Number(right.kit) || places(left, right) || compareText(left.id, right.id);
}

function gapOrder(places: Compare<NotChecked>): Compare<NotChecked> {
  return (left, right) => places(left, right) || compareText(left.reason, right.reason);
}

function listed({ text, file, ...finding }: InspectFinding): ListedFinding {
  const shown = {
    text: text?.text ?? null,
    cut: text?.cut ?? 0,
    hidesCommand: text?.hidesCommand === true,
  };
  return { ...finding, file: shownPath(file), ...shown };
}

function leftOutOf(
  perFile: ReadonlyMap<string, number>,
  shown: readonly { file: string }[],
  order: Compare<string>,
): LeftOut[] {
  const left = new Map(perFile);
  for (const { file } of shown) left.set(file, (left.get(file) ?? 0) - 1);
  return [...left]
    .filter(([, count]) => count > 0)
    .sort(([one], [other]) => order(one, other))
    .map(([file, count]) => ({ file: shownPath(file), count }));
}

/** Starts an empty {@link Tally}, which lists what lies in `agentFolders` with the folder above them. */
export function findingTally(max = MAX_LISTED, agentFolders: readonly string[] = []): Tally {
  const files = fileOrder(agentFolders);
  const places = placeOrder(files);
  const kinds = INSPECT_KINDS.map((kind) => [kind, firstOf(max, findingOrder(places))] as const);
  const byKind = new Map(kinds);
  const gaps = firstOf(max, gapOrder(places));
  const perFile = new Map<string, number>();
  const countOf = (kind: InspectKind): number => byKind.get(kind)?.count() ?? 0;
  const count = (file: string): unknown => perFile.set(file, (perFile.get(file) ?? 0) + 1);
  return {
    add: (finding) => {
      count(finding.file);
      byKind.get(finding.kind)?.add(finding);
    },
    skip: (place) => {
      count(place.file);
      gaps.add(place);
    },
    listing: () => {
      const findings = kinds.flatMap(([, first]) => first.items());
      const leftOut = leftOutOf(perFile, [...findings, ...gaps.items()], files);
      return {
        counts: {
          runs: countOf('runs'),
          allows: countOf('allows'),
          sends: countOf('sends'),
          unknown: countOf('unknown'),
          note: countOf('note'),
          notChecked: gaps.count(),
        },
        complete: gaps.count() === 0,
        findings: findings.map(listed),
        notChecked: gaps
          .items()
          .map(({ file, line, reason, problem }) => ({ file: shownPath(file), line, reason, problem })),
        leftOut: leftOut.slice(0, max),
        filesNotNamed: Math.max(leftOut.length - max, 0),
      };
    },
  };
}
