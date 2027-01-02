import { BRAND } from '../../src/core/brand.js';
import type { Arm } from '../harness/types.js';
import { fill, type Holes, listed, REASONS, WORDS } from './answer-words.js';
import { MEASURES } from './measures.js';
import { dollars, minutes, whole } from './report.js';
import {
  ARMS,
  FEWEST_RUNS,
  leftOutBecause,
  readResults,
  type ResultLine,
  type Results,
  type Shared,
} from './results-file.js';
import { startsOf } from './starts.js';
import {
  FEWEST_BETTER,
  judge,
  type Outcome,
  runsPerArm,
  type ScenarioVerdict,
  type Verdict,
} from './verdict.js';

/** Which of the four answers in `benchmarks/scenarios/README.md` a results file leads to. Only the file decides. */
export type Letter = 'A' | 'B' | 'C' | 'D';

/** The README's answer to "Does Claude work better with it?", with every hole filled. */
export interface Answer {
  readonly letter: Letter;
  readonly madeUp: boolean;
  readonly text: string;
}

const RULES = 'benchmarks/scenarios/README.md#what-the-readme-will-say';
/** How long lost runs can be made again: GitHub starts a run again for 30 days. */
const DAYS_TO_REPEAT = 30;
const DAY_MS = 86_400_000;
const product = BRAND.displayName;

const PROGRAM: Readonly<Record<Shared, string>> = {
  claude: 'Claude Code',
  model: "Claude Code's model",
  kit: product,
  harness: 'our test program',
};

const sumOf = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0);

const dayText = (day: string): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

function costsOf({ arms }: ScenarioVerdict): readonly [string, string] {
  const values = [arms.with.spread.median, arms.without.spread.median] as const;
  const short = (value: number): string => `US$${value.toFixed(2)}`;
  // Two decimals, unless the two would then read as equal.
  const format = short(values[0]) === short(values[1]) ? dollars : short;
  const text = (value: number): string =>
    value === Infinity ? 'at least half of the runs failed' : format(value);
  return [text(values[0]), text(values[1])];
}

function named(verdict: ScenarioVerdict): string {
  const { measure, arms } = verdict;
  if (measure.kind === 'cost') {
    const [withKit, without] = costsOf(verdict);
    return `${measure.inWords} (${withKit}, without it ${without})`;
  }
  const of = (arm: Arm): string => `${String(arms[arm].successes)} of ${String(arms[arm].runs)}`;
  return `${measure.inWords} (${of('with')} runs, without it ${of('without')})`;
}

const withOutcome = ({ scenarios }: Verdict, outcome: Outcome): readonly ScenarioVerdict[] =>
  scenarios.filter((each) => each.outcome === outcome);

function costHoles({ scenarios }: Verdict): Holes {
  const tokens = (arm: Arm): string => whole(sumOf(scenarios.map(({ arms }) => arms[arm].tokens.median)));
  const times = ARMS.map((arm) => scenarios.flatMap(({ arms }) => arms[arm].durationMs?.median ?? []));
  const known = times.every((medians) => medians.length === scenarios.length);
  const [minutesWith = '', minutesWithout = ''] = known
    ? times.map((medians) => minutes(sumOf(medians)))
    : [];
  return { tokensWith: tokens('with'), tokensWithout: tokens('without'), minutesWith, minutesWithout };
}

/** How many runs of all tasks did not count, for each arm. */
function lostHoles(lines: readonly ResultLine[]): {
  readonly lostWith: string;
  readonly lostWithout: string;
} {
  const lost = (arm: Arm): string =>
    String(lines.filter((line) => line.arm === arm && leftOutBecause(line) !== undefined).length);
  return { lostWith: lost('with'), lostWithout: lost('without') };
}

function holesOf(verdict: Verdict, lines: readonly ResultLine[]): Holes {
  const count = (outcome: Outcome): string => String(withOutcome(verdict, outcome).length);
  const names = (outcome: Outcome): string => listed(withOutcome(verdict, outcome).map(named));
  return {
    product,
    tasks: String(verdict.scenarios.length),
    better: count('better'),
    betterTasks: names('better'),
    worse: count('worse'),
    worseTasks: names('worse'),
    same: count('no difference'),
    noResult: count('no verdict'),
    runs: runsPerArm(verdict),
    ...costHoles(verdict),
    ...lostHoles(lines),
  };
}

function letterOf(verdict: Verdict): Letter {
  const count = (outcome: Outcome): number => withOutcome(verdict, outcome).length;
  const [better, none] = [count('better'), count('no verdict')];
  if (better >= FEWEST_BETTER) return 'A';
  if (count('worse') > 0) return 'C';
  return none > 0 && better + none >= FEWEST_BETTER ? 'D' : 'B';
}

function templatesFor(letter: 'A' | 'B' | 'C', verdict: Verdict): readonly string[] {
  const count = (outcome: Outcome): number => withOutcome(verdict, outcome).length;
  const [better, worse, none] = [count('better'), count('worse'), count('no verdict')];
  const hasTimes = verdict.scenarios.every(({ arms }) => ARMS.every((arm) => arms[arm].durationMs));
  const cost = hasTimes ? WORDS.cost : WORDS.costWithoutTime;
  switch (letter) {
    case 'A':
      return [worse >= better ? WORDS.quietYes : WORDS.yes, cost, WORDS.luck];
    case 'B':
      return [better === 1 ? WORDS.oneBetter : WORDS.notShown, cost, WORDS.smallGap];
    case 'C':
      return [
        // With the lost tasks the gate could still have been met, so "No" would say too much.
        `${better + none >= FEWEST_BETTER ? WORDS.unsureNo : WORDS.no} ${WORDS.besideNo}`,
        cost,
        WORDS.luck,
      ];
  }
}

const unknownText = (day: string, reasons: readonly string[]): string =>
  fill(WORDS.unknown, { day: dayText(day), reason: listed(reasons) });

function judgedAnswer(results: Results): Omit<Answer, 'madeUp'> {
  const verdict = judge(results);
  const letter = letterOf(verdict);
  const holes = holesOf(verdict, results.lines);
  if (letter === 'D') return { letter, text: unknownText(verdict.firstDay, [fill(REASONS.noResult, holes)]) };
  const texts = templatesFor(letter, verdict).map((template) => fill(template, holes));
  return { letter, text: texts.join(' ') };
}

function tooFewReasons(lines: readonly ResultLine[]): string[] {
  const tasks = Object.keys(MEASURES);
  const countIn = (id: string, arm: Arm): number =>
    lines.filter((line) => line.scenario === id && line.arm === arm && leftOutBecause(line) === undefined)
      .length;
  if (tasks.every((id) => ARMS.every((arm) => countIn(id, arm) >= FEWEST_RUNS))) return [];
  const atLeast = tasks.length * ARMS.length * FEWEST_RUNS;
  const planned = Math.max(atLeast, sumOf(startsOf(lines).map(({ plannedSessions }) => plannedSessions)));
  const isStopped = lines.length < planned;
  const lost = { product, ...lostHoles(lines) };
  const hasLost = lost.lostWith !== '0' || lost.lostWithout !== '0';
  return [
    ...(isStopped ? [fill(REASONS.stopped, { done: String(lines.length), planned: String(planned) })] : []),
    ...(hasLost ? [fill(REASONS.tooFew, lost)] : []),
  ];
}

// Runs that are missing are made again first, so the answer waits as long as that can be done.
function assertOver(lines: readonly ResultLine[], today: string): void {
  const last =
    lines
      .map(({ date }) => date)
      .sort()
      .at(-1) ?? today;
  const over = new Date(Date.parse(last) + DAYS_TO_REPEAT * DAY_MS).toISOString().slice(0, 10);
  if (today >= over) return;
  throw new Error(
    `There are too few runs that count, and until ${over} they can be made again. The README keeps "not measured yet".`,
  );
}

function unjudgedAnswer({ lines, mixed }: Results, today: string): Omit<Answer, 'madeUp'> {
  const few = tooFewReasons(lines);
  if (few.length > 0) assertOver(lines, today);
  const program = listed(mixed.map((what) => PROGRAM[what]));
  const reasons = [...few, ...(mixed.length > 0 ? [fill(REASONS.mixed, { program })] : [])];
  const firstDay = lines.map(({ date }) => date).sort()[0] ?? today;
  return { letter: 'D', text: unknownText(firstDay, reasons) };
}

function linksAndFacts(runsAt: string, lines: readonly ResultLine[]): string {
  const unique = (values: readonly (string | null | undefined)[]): string =>
    [...new Set(values.filter((value) => typeof value === 'string'))].join(' and ');
  const days = lines.map(({ date }) => date).sort();
  const ends = unique([days[0], days.at(-1)].map((day) => day && dayText(day)));
  const facts = [
    `${product} ${unique(lines.map(({ kit }) => kit))}`.trim(),
    unique(lines.map(({ model }) => model)),
    ends.replace(' and ', ' to '),
  ];
  return [
    `[Every run, the failed ones too](${runsAt})`,
    `[The rule, written before the first run](${RULES})`,
    facts.filter((fact) => fact !== '').join(', '),
  ].join(' · ');
}

/**
 * Picks the README's answer for a results file and fills its holes, by the rules in `benchmarks/scenarios/README.md`.
 * Throws when the file itself is wrong, and while lost runs can still be made again. `runsAt` is where the runs lie.
 */
export function answerTo(jsonl: string, runsAt: string, today: string): Answer {
  const results = readResults(jsonl);
  const { lines, madeUp, problems, wrong } = results;
  if (wrong.length > 0) {
    throw new Error(`The results file itself is wrong, so there is no answer:\n- ${wrong.join('\n- ')}`);
  }
  const { letter, text } = problems.length > 0 ? unjudgedAnswer(results, today) : judgedAnswer(results);
  return { letter, madeUp, text: `${text}\n\n${linksAndFacts(runsAt, lines)}` };
}
