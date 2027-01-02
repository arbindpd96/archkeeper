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
const COMMITS = 'commits of the harness';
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
  durationMs: z.nullable(amount),
  model: z.nullable(z.string()),
  claudeVersion: z.nullable(z.string()),
  kit: z.optional(z.nullable(z.string())),
  kitIntegrity: z.optional(z.nullable(z.string())),
  commit: z.string(),
});

/** What the verdict reads from one line of a results file. */
export type ResultLine = z.infer<typeof LINE>;

/** What all runs of a file have to share. */
export type Shared = 'model' | 'claude' | 'kit' | 'harness';

/** A results file as read: with any problem, there is no verdict. */
export interface Results {
  readonly lines: readonly ResultLine[];
  readonly madeUp: boolean;
  readonly problems: readonly string[];
  /** The problems that make the file itself wrong. Without any, its runs are only too few or too different. */
  readonly wrong: readonly string[];
  /** What the runs do not share. */
  readonly mixed: readonly Shared[];
}

/** What decides whether a run counts, in a line that was read and in one the harness is about to write. */
type Countable = Pick<ResultLine, 'counted' | 'reason' | 'costUsd' | 'tokens' | 'model' | 'claudeVersion'> & {
  readonly checks: readonly unknown[];
};

/** All tokens of a run, or 0 when Claude Code named none. */
export function totalTokens({ tokens }: Pick<ResultLine, 'tokens'>): number {
  if (tokens === null) return 0;
  return tokens.input + tokens.output + tokens.cacheRead + tokens.cacheCreation;
}

/** Why a run is left out of the verdict, or undefined when it counts. */
export function leftOutBecause(line: Countable): string | undefined {
  if (!line.counted) return line.reason ?? 'the file gives no reason';
  if (line.checks.length === 0) return 'the line holds no checks';
  // No session takes 0 tokens, so a 0 means that the stream named none.
  if (line.costUsd === null || totalTokens(line) === 0) return 'Claude Code named no cost or no tokens';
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
  return [
    ...(found.includes(HARNESS_TEST)
      ? [
          `it holds lines of ${HARNESS_TEST}, which tests the harness only: judge a copy without them, and publish the whole file`,
        ]
      : []),
    ...unknown.map((id) => `no measure was named for the scenario ${id}`),
  ];
}

const missingScenarios = (lines: readonly ResultLine[]): string[] =>
  Object.keys(MEASURES)
    .filter((id) => lines.every(({ scenario }) => scenario !== id))
    .map((id) => `the scenario ${id} is missing: a verdict without it could hide a bad result`);

const counts = (line: ResultLine): boolean => leftOutBecause(line) === undefined;

/** The published kit a line tested, with its checksum, or undefined when the line does not name both. */
export const kitOf = ({ kit, kitIntegrity }: ResultLine): string | undefined =>
  kit && kitIntegrity ? `${kit} (${kitIntegrity})` : undefined;

const SHORT_NAME = /^[\w.\-:/@+[\]]{1,40}$/;
// As npm writes it: the longest in use, SHA-512, takes 95 characters.
const CHECKSUM = /^[\w\-+/=]{1,100}$/;

// Report and chart print these as they stand, so a sentence or a control character there would speak for the result.
const hasPlainNames = ({ model, claudeVersion, kit, commit, kitIntegrity }: ResultLine): boolean =>
  [model, claudeVersion, kit, commit].every((name) => SHORT_NAME.test(name ?? 'none')) &&
  CHECKSUM.test(kitIntegrity ?? 'none');

function nameProblems(read: readonly (ResultLine | undefined)[]): string[] {
  const odd = read.flatMap((line, index) => (line === undefined || hasPlainNames(line) ? [] : [index + 1]));
  const [first] = odd;
  if (first === undefined) return [];
  const where = odd.length === 1 ? `line ${String(first)} holds` : `${String(odd.length)} lines hold`;
  const from = odd.length === 1 ? '' : `, the first is line ${String(first)}`;
  return [`${where} a model, version, checksum or commit that is no short name without spaces${from}`];
}

// A kit from the repository can still be changed to fit the scenarios, and nobody could fetch the same one again.
function kitProblems(lines: readonly ResultLine[]): string[] {
  const unnamed = lines.filter((line) => line.mode === 'live' && kitOf(line) === undefined).length;
  if (unnamed === 0) return [];
  return [`${String(unnamed)} live runs do not name the published version of the kit and its checksum`];
}

// The first start's commit, since whoever may choose after the runs can choose the better ones.
const ONE_COMMIT =
  '. All starts need one commit: keep that of the first, press "Re-run all jobs" on that start on GitHub, which keeps its commit, and publish the other files too';

interface Mixture {
  readonly what: Shared;
  readonly problem: string;
}

function mixturesIn(lines: readonly ResultLine[]): Mixture[] {
  const counting = lines.filter(counts);
  const kinds: readonly (readonly [Shared, string, readonly (string | null)[]])[] = [
    // A run on another model or version than the others may be the very reason why it does not count.
    ['model', 'models', counting.map(({ model }) => model)],
    ['claude', 'versions of Claude Code', counting.map(({ claudeVersion }) => claudeVersion)],
    ['kit', 'versions of the kit', lines.flatMap((line) => kitOf(line) ?? [])],
    ['harness', COMMITS, lines.map(({ commit }) => commit)],
  ];
  return kinds.flatMap(([what, name, found]) => {
    const values = unique(found);
    const wayOut = name === COMMITS ? ONE_COMMIT : '';
    return values.length > 1 ? [{ what, problem: `it mixes ${name}: ${values.join(', ')}${wayOut}` }] : [];
  });
}

// Dry and live runs come together only by hand.
function modeProblems(lines: readonly ResultLine[]): string[] {
  const modes = unique(lines.map(({ mode }) => mode));
  return modes.length > 1 ? [`it mixes modes: ${modes.join(', ')}`] : [];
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
  const unreadable = (wrong: string[]): Results => ({ lines, madeUp, problems: wrong, wrong, mixed: [] });
  if (texts.length === 0) return unreadable(['it holds no results']);
  const broken = read.flatMap((line, index) =>
    line === undefined ? [`line ${String(index + 1)} is not a whole results line`] : [],
  );
  broken.push(...nameProblems(read));
  const cutOff = jsonl.endsWith('\n') ? [] : ['it was cut off: the last line does not end'];
  if (broken.length + cutOff.length > 0) return unreadable([...cutOff, ...broken]);
  // `held` for the starts: in `lines`, the limit has ended both runs of its pair.
  const wrong = [
    ...repeatedRuns(lines),
    ...scenarioProblems(lines),
    ...kitProblems(lines),
    ...modeProblems(lines),
    ...startProblems(held),
  ];
  const mixtures = mixturesIn(lines);
  const few = [...missingScenarios(lines), ...countProblems(lines)];
  const problems = [...wrong, ...mixtures.map(({ problem }) => problem), ...few];
  return { lines, madeUp, problems, wrong, mixed: mixtures.map(({ what }) => what) };
}
