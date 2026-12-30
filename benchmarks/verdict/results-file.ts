import * as z from 'zod/mini';
import type { Arm } from '../harness/types.js';
import { MEASURES } from './measures.js';

/** The fewest runs per scenario and arm that count and allow a verdict (ROADMAP v0.3 M6). */
export const FEWEST_RUNS = 10;

/** The two arms, in the order every report shows them. */
export const ARMS: readonly Arm[] = ['with', 'without'];

const HARNESS_TEST = 'smoke';
const amount = z.number().check(z.nonnegative());

const LINE = z.object({
  schema: z.literal(1),
  mode: z.enum(['dry', 'live']),
  madeUp: z.boolean(),
  date: z.string().check(z.regex(/^\d{4}-\d{2}-\d{2}$/)),
  scenario: z.string(),
  arm: z.enum(['with', 'without']),
  run: z.int().check(z.positive()),
  counted: z.boolean(),
  reason: z.nullable(z.string()),
  checks: z.array(z.object({ name: z.string(), pass: z.boolean() })),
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

function mixtureProblems(lines: readonly ResultLine[]): string[] {
  const kinds: readonly (readonly [string, (line: ResultLine) => string | null])[] = [
    ['models', ({ model }) => model],
    ['versions of Claude Code', ({ claudeVersion }) => claudeVersion],
    ['commits of the kit', ({ commit }) => commit],
    ['modes', ({ mode }) => mode],
  ];
  return kinds.flatMap(([name, valueOf]) => {
    const values = unique(lines.map(valueOf).filter((value) => value !== null));
    return values.length > 1 ? [`it mixes ${name}: ${values.join(', ')}`] : [];
  });
}

const ofArm = (lines: readonly ResultLine[], arm: Arm): ResultLine[] =>
  lines.filter((line) => line.arm === arm);

// Several starts may be joined into one file, so a run number can come back, but always once in each arm.
function pairProblems(scenario: string, lines: readonly ResultLine[]): string[] {
  const runs = unique(lines.map(({ run }) => run));
  // Every start counts its runs from 1 without a gap, so a gap is a pair that somebody took out.
  const gone = Math.max(...runs) - runs.length;
  const gap =
    gone === 0 ? [] : [`${scenario}: the run numbers have a gap, ${String(gone)} missing in both arms`];
  const halves = runs.flatMap((run) => {
    const [withKit = 0, without = 0] = ARMS.map(
      (arm) => ofArm(lines, arm).filter((line) => line.run === run).length,
    );
    if (withKit === without) return [];
    const missing = withKit < without ? 'with' : 'without';
    return [`${scenario}, run ${String(run)}: the run ${missing} the kit is missing`];
  });
  return [...gap, ...halves];
}

function countProblems(scenario: string, lines: readonly ResultLine[]): string[] {
  return ARMS.flatMap((arm) => {
    const count = ofArm(lines, arm).filter((line) => leftOutBecause(line) === undefined).length;
    if (count >= FEWEST_RUNS) return [];
    return [`${scenario}, ${arm} the kit: ${String(count)} runs count, and it takes ${String(FEWEST_RUNS)}`];
  });
}

function armProblems(lines: readonly ResultLine[]): string[] {
  return Object.keys(MEASURES).flatMap((scenario) => {
    const own = lines.filter((line) => line.scenario === scenario);
    return own.length === 0 ? [] : [...pairProblems(scenario, own), ...countProblems(scenario, own)];
  });
}

function repeatedLines(texts: readonly string[]): string[] {
  return texts.flatMap((text, index) => {
    const first = texts.indexOf(text);
    return first === index ? [] : [`line ${String(index + 1)} repeats line ${String(first + 1)}`];
  });
}

const isMadeUp = ({ mode, madeUp }: ResultLine): boolean => mode !== 'live' || madeUp;

/** Reads a results file and lists everything that forbids a verdict on it. */
export function readResults(jsonl: string): Results {
  const texts = jsonl.split(/\r?\n/).filter((text) => text.trim() !== '');
  const read = texts.map(parsed);
  const lines = read.filter((line) => line !== undefined);
  const madeUp = lines.some(isMadeUp);
  if (texts.length === 0) return { lines, madeUp, problems: ['it holds no results'] };
  const broken = read.flatMap((line, index) =>
    line === undefined ? [`line ${String(index + 1)} is not a whole results line`] : [],
  );
  const cutOff = jsonl.endsWith('\n') ? [] : ['it was cut off: the last line does not end'];
  if (broken.length + cutOff.length > 0) return { lines, madeUp, problems: [...cutOff, ...broken] };
  const problems = [
    ...repeatedLines(texts),
    ...scenarioProblems(lines),
    ...mixtureProblems(lines),
    ...armProblems(lines),
  ];
  return { lines, madeUp, problems };
}
