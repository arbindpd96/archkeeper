import { ACCOUNT_LIMIT } from '../harness/account-limit.js';
import { pairsOf, type Slot } from '../harness/order.js';
import type { Arm } from '../harness/types.js';
import { MEASURES } from './measures.js';
import type { ResultLine } from './results-file.js';

/** One start of the benchmark: how much of what it planned is in the file, without the harness test. */
export interface Start {
  readonly id: string;
  readonly plannedRuns: number;
  readonly sessions: number;
  readonly plannedSessions: number;
}

interface StartLines {
  readonly id: string;
  readonly plans: readonly number[];
  readonly lines: readonly ResultLine[];
  /** Every planned session, in the order the harness holds them. */
  readonly order: readonly Slot<string>[];
  /** How far the start got: the place of its last session in `order`, or -1. */
  readonly last: number;
}

const TRIAL_RUNS = 1;

const keyOf = ({ scenario, arm, run }: Slot<string>): string => `${scenario} ${arm} ${String(run)}`;

function byStart(all: readonly ResultLine[]): StartLines[] {
  const judged = all.filter(({ scenario }) => Object.hasOwn(MEASURES, scenario));
  return [...new Set(judged.map(({ start }) => start))].map((id) => {
    const lines = judged.filter(({ start }) => start === id);
    const plans = [...new Set(lines.map(({ plannedRuns }) => plannedRuns))];
    const order = pairsOf(Object.keys(MEASURES), Math.max(...plans)).flat();
    const held = new Set(lines.map(keyOf));
    return { id, plans, lines, order, last: order.findLastIndex((slot) => held.has(keyOf(slot))) };
  });
}

// The harness holds its sessions in a fixed order and never skips one.
// So whatever is missing before the last one was taken out of the file.
function takenOut({ id, lines, order, last }: StartLines): string[] {
  const held = new Set(lines.map(keyOf));
  const missing = new Map<string, number[]>();
  for (const slot of order.slice(0, Math.max(0, last)).filter((each) => !held.has(keyOf(each)))) {
    const place = `${slot.scenario} ${slot.arm} the kit`;
    missing.set(place, [...(missing.get(place) ?? []), slot.run]);
  }
  return [...missing].map(
    ([place, runs]) =>
      `start ${id}: ${place} lacks run ${runs.join(', ')}, though the start went on after that`,
  );
}

const samePair = (one: Slot<string>, other: Slot<string>): boolean =>
  one.scenario === other.scenario && one.run === other.run;

// The harness stops at the account's limit. Else a bad run could be called one and would not be held against its arm.
function wentOnAfterLimit({ id, lines, order, last }: StartLines): string[] {
  const end = order[last];
  return lines
    .filter((line) => line.ended === ACCOUNT_LIMIT && end !== undefined && keyOf(line) !== keyOf(end))
    .map(
      (line) =>
        `start ${id}: the account's limit ended run ${String(line.run)} of ${line.scenario} ${line.arm} the kit, though the start went on after that`,
    );
}

function problemsOf(start: StartLines): string[] {
  const { id, plans, lines } = start;
  if (plans.length > 1) return [`start ${id} names several numbers of planned runs: ${plans.join(', ')}`];
  const [planned = 0] = plans;
  if (planned === TRIAL_RUNS) {
    return [`start ${id} planned 1 run per arm, so it is a trial: publish it, but judge a copy without it`];
  }
  const beyond = [...new Set(lines.map(({ run }) => run).filter((run) => run > planned))];
  return [
    ...beyond.map(
      (run) => `start ${id} planned ${String(planned)} runs per arm, but holds run ${String(run)}`,
    ),
    ...takenOut(start),
    ...wentOnAfterLimit(start),
  ];
}

/** Lists why the lines of the starts cannot be what the harness wrote, and any trial among them. */
export const startProblems = (lines: readonly ResultLine[]): string[] => byStart(lines).flatMap(problemsOf);

/** The runs whose partner in the other arm was never held, because their start stopped between the two. */
export function halfPairs(lines: readonly ResultLine[]): ReadonlySet<ResultLine> {
  const halves = byStart(lines).flatMap((start) => {
    const slot = start.order[start.last];
    // Pairs begin at even places, so a start that got no further than one stopped inside a pair.
    if (slot === undefined || start.last % 2 === 1) return [];
    return start.lines.filter((line) => keyOf(line) === keyOf(slot));
  });
  return new Set(halves);
}

/** The runs of every pair in which the account's limit ended one. */
export function limitedPairs(lines: readonly ResultLine[]): ReadonlySet<ResultLine> {
  const pairs = byStart(lines).flatMap(({ lines: own }) => {
    const limited = own.filter(({ ended }) => ended === ACCOUNT_LIMIT);
    return own.filter((line) => limited.some((each) => samePair(each, line)));
  });
  return new Set(pairs);
}

/** The starts in a file without problems, in the order they appear. */
export const startsOf = (lines: readonly ResultLine[]): Start[] =>
  byStart(lines).map(({ id, plans, lines: own, order }) => ({
    id,
    plannedRuns: Math.max(...plans),
    sessions: own.length,
    plannedSessions: order.length,
  }));

/** Whether a start ended before it held every session it planned. */
export const endedEarly = ({ sessions, plannedSessions }: Start): boolean => sessions < plannedSessions;

/** What makes two lines the same run, whatever else they say. */
export function runKey(line: { start: string; scenario: string; arm: Arm; run: number }): string {
  return `${line.start} ${keyOf(line)}`;
}
