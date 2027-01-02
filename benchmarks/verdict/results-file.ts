import * as z from 'zod/mini';
import { ACCOUNT_LIMIT } from '../harness/account-limit.js';
import type { Arm } from '../harness/types.js';
import { MEASURES } from './measures.js';
import { halfPairs, limitedPairs, runKey, startProblems } from './starts.js';

/** The fewest runs per scenario and arm that allow a verdict, as docs/ROADMAP.md sets it. */
export const FEWEST_RUNS = 10;

/** The two arms, in the order every report shows them. */
export const ARMS: readonly Arm[] = ['with', 'without'];

const HARNESS_TEST = 'smoke';
// The most `--runs` accepts.
const MOST_PLANNED = 99;
const amount = z.number().check(z.nonnegative());

const LINE = z.object({
  schema: z.literal([1, 2]),
  mode: z.enum(['dry', 'live']),
  madeUp: z.boolean(),
  date: z.string().check(z.regex(/^\d{4}-\d{2}-\d{2}$/)),
  start: z.string().check(z.regex(/^[\w-]+$/)),
  plannedRuns: z.int().check(z.positive(), z.maximum(MOST_PLANNED)),
  scenario: z.string(),
  arm: z.enum(['with', 'without']),
  run: z.int().check(z.positive()),
  counted: z.boolean(),
  reason: z.nullable(z.string()),
  checks: z.array(z.object({ name: z.string(), pass: z.boolean() })),
  ended: z.nullable(z.string()),
  costUsd: z.nullable(amount),
  tokens: z.nullable(z.object({ input: amount, output: amount, cacheRead: amount, cacheCreation: amount })),
  model: z.nullable(z.string()),
  claudeVersion: z.nullable(z.string()),
  commit: z.string(),
});

/** What the verdict reads from one line of a results file. */
export type ResultLine = z.infer<typeof LINE>;

/** A results file as read: with any problem, there is no verdict. */
export interface Results {
  readonly lines: readonly ResultLine[];
  readonly madeUp: boolean;
  readonly problems: readonly string[];
}

/** Why a run is left out of the verdict, or undefined when it counts. */
export function leftOutBecause(line: ResultLine): string | undefined {
  if (!line.counted) return line.reason ?? 'the file gives no reason';
  if (line.checks.length === 0) return 'the line holds no checks';
  if (line.costUsd === null || line.tokens === null) return 'Claude Code named no cost or no tokens';
  return line.model === null || line.claudeVersion === null
    ? 'Claude Code named no model or no version'
    : undefined;
}

const unique = <T>(values: readonly T[]): T[] => [...new Set(values)];

function parsed(text: string): ResultLine | undefined {
  try {
    const result = LINE.safeParse(JSON.parse(text));
    return result.success ? result.data : undefined;
  } catch {
    return undefined;
  }
}

function scenarioProblems(lines: readonly ResultLine[]): string[] {
  const found = unique(lines.map(({ scenario }) => scenario));
  const unknown = found.filter((id) => id !== HARNESS_TEST && !Object.hasOwn(MEASURES, id));
  const missing = Object.keys(MEASURES).filter((id) => !found.includes(id));
  return [
    ...(found.includes(HARNESS_TEST)
      ? [
          `it holds lines of ${HARNESS_TEST}, which tests the harness only: judge a copy without them, and publish the whole file`,
        ]
      : []),
    ...unknown.map((id) => `no measure was named for the scenario ${id}`),
    ...missing.map((id) => `the scenario ${id} is missing: a verdict without it could hide a bad result`),
  ];
}

const counts = (line: ResultLine): boolean => leftOutBecause(line) === undefined;

function mixtureProblems(lines: readonly ResultLine[]): string[] {
  const counting = lines.filter(counts);
  const kinds: readonly (readonly [string, readonly (string | null)[]])[] = [
    // A run on another model or version than the others may be the very reason why it does not count.
    ['models', counting.map(({ model }) => model)],
    ['versions of Claude Code', counting.map(({ claudeVersion }) => claudeVersion)],
    ['commits of the kit', lines.map(({ commit }) => commit)],
    ['modes', lines.map(({ mode }) => mode)],
  ];
  return kinds.flatMap(([name, found]) => {
    const values = unique(found);
    return values.length > 1 ? [`it mixes ${name}: ${values.join(', ')}`] : [];
  });
}

function countProblems(lines: readonly ResultLine[]): string[] {
  const found = Object.keys(MEASURES).filter((id) => lines.some(({ scenario }) => scenario === id));
  return found.flatMap((scenario) =>
    ARMS.flatMap((arm) => {
      const own = lines.filter((line) => line.scenario === scenario && line.arm === arm);
      const count = own.filter(counts).length;
      if (count >= FEWEST_RUNS) return [];
      return [
        `${scenario}, ${arm} the kit: ${String(count)} runs count, and it takes ${String(FEWEST_RUNS)}`,
      ];
    }),
  );
}

function repeatedRuns(lines: readonly ResultLine[]): string[] {
  const keys = lines.map(runKey);
  return keys.flatMap((key, index) => {
    const first = keys.indexOf(key);
    return first === index
      ? []
      : [`line ${String(index + 1)} repeats line ${String(first + 1)}: the same run of the same start`];
  });
}

// A run with a fault of its own keeps it, whatever ended the run beside it.
function withoutUnevenPairs(lines: readonly ResultLine[]): ResultLine[] {
  const limited = limitedPairs(lines);
  const halves = halfPairs(lines);
  return lines.map((line) => {
    if (leftOutBecause(line) !== undefined) return line;
    if (limited.has(line)) {
      const reason = "the account's limit ended the same run in the other arm";
      return { ...line, counted: false, ended: ACCOUNT_LIMIT, reason };
    }
    if (!halves.has(line)) return line;
    return { ...line, counted: false, reason: 'the start stopped before the same run in the other arm' };
  });
}

const isMadeUp = ({ mode, madeUp }: ResultLine): boolean => mode !== 'live' || madeUp;

/** Reads a results file and lists everything that forbids a verdict on it. */
export function readResults(jsonl: string): Results {
  const texts = jsonl.split(/\r?\n/).filter((text) => text.trim() !== '');
  const read = texts.map(parsed);
  const held = read.filter((line) => line !== undefined);
  const lines = withoutUnevenPairs(held);
  const madeUp = lines.some(isMadeUp);
  if (texts.length === 0) return { lines, madeUp, problems: ['it holds no results'] };
  const broken = read.flatMap((line, index) =>
    line === undefined ? [`line ${String(index + 1)} is not a whole results line`] : [],
  );
  const cutOff = jsonl.endsWith('\n') ? [] : ['it was cut off: the last line does not end'];
  if (broken.length + cutOff.length > 0) return { lines, madeUp, problems: [...cutOff, ...broken] };
  const problems = [
    ...repeatedRuns(lines),
    ...scenarioProblems(lines),
    ...mixtureProblems(lines),
    // As they were held: in `lines`, the limit has ended both runs of its pair.
    ...startProblems(held),
    ...countProblems(lines),
  ];
  return { lines, madeUp, problems };
}
