import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { runProbes } from '../probes/run.js';
import { SCENARIOS } from '../scenarios/index.js';
import { answerCommand, VERDICT_EXIT, verdictCommand } from '../verdict/command.js';
import { MEASURES } from '../verdict/measures.js';
import type { Limits } from './budget.js';
import { claudeSession, liveClock } from './claude.js';
import type { ConversationFile } from './conversation.js';
import { type Credential, liveCredential } from './credential.js';
import { forecastText } from './forecast.js';
import { publishProblems } from './leaks.js';
import { headCommit } from './project.js';
import { type FetchRelease, withPublishedKit } from './published.js';
import { recordedSession } from './recorded.js';
import { type Plan, runBenchmark, type Sink, type Summary } from './runs.js';
import type { PublishedKit, Scenario, Session } from './types.js';

const USAGE = [
  'Usage:',
  '  npm run bench -- [--runs <n>] [--scenario <id>]... [--kit-version <x.y.z>] [--out <new file>]',
  '      [--conversations <new file>]',
  '      Dry run: plays recorded sessions. No key, no cost, and no network unless it fetches a published version.',
  '  npm run bench -- --live --kit-version <x.y.z> --model <name> --claude-version <x.y.z> --cap-usd <n>',
  '      --per-run-usd <n> --out <new file> --conversations <new file>',
  '      Live run of a published version: costs money, and starts only from the Benchmark workflow.',
  '  npm run bench -- --dev [--kit-version <x.y.z>] and the rest as for --live',
  '      Development run: costs money too. Takes only scenarios no verdict judges, at most 3 runs per arm.',
  '  npm run bench -- --probe --model <name> --claude-version <x.y.z> --cap-usd <n> --per-run-usd <n> --out <new file>',
  '      Asks Claude Code how it behaves, in 6 short sessions without the kit. Costs money too.',
  '  npm run bench -- check <file>',
  '      Fails when a file of results or of conversations may not be published.',
  '  npm run bench -- verdict <file> [--chart <file.svg>]',
  '      Says who did better in each scenario. Exit code 0: the gate is met; 1: it is not, or the data is made up;',
  '      2: there is no verdict, since the file allows none or something went wrong.',
  '  npm run bench -- answer <file>',
  '      Prints what the README says about the result. The file alone decides which of the fixed answers it is.',
].join('\n');

const DRY_LIMITS = { capUsd: 5, perRunUsd: 1 };
const MOST_DEV_RUNS = 3;

const OPTIONS = {
  live: { type: 'boolean', default: false },
  dev: { type: 'boolean', default: false },
  probe: { type: 'boolean', default: false },
  runs: { type: 'string', default: '1' },
  scenario: { type: 'string', multiple: true, default: [] as string[] },
  'cap-usd': { type: 'string' },
  'per-run-usd': { type: 'string' },
  model: { type: 'string' },
  'claude-version': { type: 'string' },
  'kit-version': { type: 'string' },
  out: { type: 'string' },
  conversations: { type: 'string' },
  chart: { type: 'string' },
} as const;

/** The parts of the process the command uses, so a test can pass its own. */
export interface Io {
  readonly env: NodeJS.ProcessEnv;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  /** Where a published version comes from, when not from the npm registry. */
  readonly fetchRelease?: FetchRelease;
}

const parse = (args: readonly string[]) =>
  parseArgs({ args: [...args], options: OPTIONS, allowPositionals: true });
type Values = ReturnType<typeof parse>['values'];

function amount(name: string, text: string): number {
  if (!/^\d+(\.\d+)?$/.test(text)) throw new Error(`--${name} needs a plain number, not "${text}".`);
  return Number(text);
}

function runCount(text: string, mode: Plan['mode']): number {
  if (!/^[1-9]\d?$/.test(text)) throw new Error(`--runs needs a whole number from 1 to 99, not "${text}".`);
  const runs = Number(text);
  if (mode === 'dev' && runs > MOST_DEV_RUNS) {
    throw new Error(`A development run takes at most ${String(MOST_DEV_RUNS)} runs per arm, not ${text}.`);
  }
  return runs;
}

const isJudged = ({ id }: Scenario): boolean => Object.hasOwn(MEASURES, id);

// The harness test says nothing about the kit and no verdict takes its lines, so a live start pays for it only by name.
function chosenScenarios(ids: readonly string[], mode: Plan['mode']): readonly Scenario[] {
  const unknown = ids.filter((id) => SCENARIOS.every((scenario) => scenario.id !== id));
  if (unknown.length > 0) {
    const known = SCENARIOS.map(({ id }) => id).join(', ');
    throw new Error(`There is no scenario ${unknown.join(', ')}. Choose from: ${known}.`);
  }
  const chosen = SCENARIOS.filter(({ id }) => ids.includes(id));
  const judged = chosen.filter(isJudged).map(({ id }) => id);
  if (mode === 'dev' && judged.length > 0) {
    throw new Error(`A development run may not touch ${judged.join(', ')}: a verdict judges it.`);
  }
  if (chosen.length > 0 || mode === 'dry') return chosen.length > 0 ? chosen : SCENARIOS;
  return SCENARIOS.filter((scenario) => isJudged(scenario) === (mode === 'live'));
}

type Needed =
  'cap-usd' | 'per-run-usd' | 'model' | 'claude-version' | 'kit-version' | 'out' | 'conversations';

function required(values: Values, name: Needed): string {
  const value = values[name];
  if (value === undefined || value === '') throw new Error(`A run that costs money needs --${name}.`);
  return value;
}

interface Paid {
  readonly credential: Credential;
  readonly limits: Limits;
  readonly model: string;
  readonly claudeVersion: string;
}

function paidSettings(values: Values, env: NodeJS.ProcessEnv): Paid {
  const credential = liveCredential(env);
  const limits = {
    capUsd: amount('cap-usd', required(values, 'cap-usd')),
    perRunUsd: amount('per-run-usd', required(values, 'per-run-usd')),
  };
  required(values, 'out');
  return {
    credential,
    limits,
    model: required(values, 'model'),
    claudeVersion: required(values, 'claude-version'),
  };
}

interface Setup {
  readonly plan: Plan;
  readonly session: Session;
}

type Base = Pick<Plan, 'scenarios' | 'runs' | 'commit'>;

function dryRun(values: Values, base: Base): Setup {
  const limits = {
    capUsd: amount('cap-usd', values['cap-usd'] ?? String(DRY_LIMITS.capUsd)),
    perRunUsd: amount('per-run-usd', values['per-run-usd'] ?? String(DRY_LIMITS.perRunUsd)),
  };
  return { plan: { ...base, mode: 'dry', limits }, session: recordedSession() };
}

function paidRun(values: Values, mode: 'live' | 'dev', base: Base, env: NodeJS.ProcessEnv): Setup {
  const { credential, limits, model, claudeVersion } = paidSettings(values, env);
  // Nobody can bring a conversation back once its project is gone.
  required(values, 'conversations');
  // Nothing may still be tuned after a run that counts, so it takes only what people can install.
  if (mode === 'live') required(values, 'kit-version');
  return {
    plan: { ...base, mode, limits, claudeVersion, credential, timeUp: liveClock() },
    session: claudeSession({ credential, model }),
  };
}

function sinkFor(out: string | undefined, io: Io): Sink {
  const progress = (text: string): void => {
    io.stderr(`${text}\n`);
  };
  if (out === undefined) {
    return {
      progress,
      result: (line) => {
        io.stdout(`${line}\n`);
      },
    };
  }
  writeFileSync(out, '', { flag: 'wx' });
  return {
    progress,
    result: (line) => {
      appendFileSync(out, `${line}\n`);
    },
  };
}

function conversationsFor(file: string | undefined): ConversationFile | undefined {
  if (file === undefined) return undefined;
  writeFileSync(file, '', { flag: 'wx' });
  return {
    save: (line) => {
      appendFileSync(file, `${line}\n`);
    },
    empty: () => {
      writeFileSync(file, '');
    },
  };
}

function report({ planned, records, spentUsd, stopped }: Summary, mode: Plan['mode']): string {
  const counted = records.filter((record) => record.counted).length;
  const money =
    mode === 'dry'
      ? 'nothing spent (recorded sessions)'
      : `US$${spentUsd.toFixed(2)} counted against the cap`;
  const totals = `${String(records.length)} of ${String(planned)} runs done, ${String(counted)} counted, ${money}.`;
  return stopped === undefined ? totals : `${totals} Stopped early: ${stopped}.`;
}

function probe(values: Values, io: Io): number {
  const plan = { ...paidSettings(values, io.env), commit: headCommit() };
  return runProbes(plan, sinkFor(values.out, io)) ? 0 : 1;
}

function modeOf({ live, dev }: Values): Plan['mode'] {
  if (live) return 'live';
  return dev ? 'dev' : 'dry';
}

function bench(values: Values, io: Io): number {
  if ([values.live, values.dev, values.probe].filter(Boolean).length > 1) {
    throw new Error('Choose one of --live, --dev and --probe.');
  }
  if (values.probe) return probe(values, io);
  const mode = modeOf(values);
  const base = {
    scenarios: chosenScenarios(values.scenario, mode),
    runs: runCount(values.runs, mode),
    commit: headCommit(),
  };
  const { plan, session } = mode === 'dry' ? dryRun(values, base) : paidRun(values, mode, base, io.env);
  const start = (kit?: PublishedKit): Summary => {
    if (kit !== undefined) io.stderr(`The kit under test is version ${kit.version}, ${kit.integrity}.\n`);
    const sink = { ...sinkFor(values.out, io), conversations: conversationsFor(values.conversations) };
    return runBenchmark({ ...plan, kit }, session, sink);
  };
  const version = values['kit-version'] ?? '';
  const summary = version === '' ? start() : withPublishedKit(version, start, io.fetchRelease);
  const forecast = mode === 'live' ? forecastText(summary.records, plan.scenarios) : '';
  io.stderr(`${[report(summary, mode), forecast].join('\n').trimEnd()}\n`);
  return summary.stopped === undefined && summary.records.some(({ counted }) => counted) ? 0 : 1;
}

function check(file: string, io: Io): number {
  const problems = publishProblems(readFileSync(file, 'utf8'));
  if (problems.length === 0) {
    io.stderr(`${file} holds no likely secret.\n`);
    return 0;
  }
  io.stderr(`Do not publish ${file}:\n${problems.join('\n')}\n`);
  return 1;
}

/** Runs `npm run bench` and returns its exit code: 0 when nothing stopped it and a run counted, or `check` finds nothing. */
export function main(args: readonly string[], io: Io): number {
  try {
    const { values, positionals } = parse(args);
    const [command, file, ...rest] = positionals;
    if (command === undefined) return bench(values, io);
    if (file !== undefined && rest.length === 0) {
      if (command === 'check') return check(file, io);
      if (command === 'verdict') return verdictCommand(file, values.chart, io);
      if (command === 'answer') return answerCommand(file, io);
    }
    throw new Error(`Unknown command: ${positionals.join(' ')}`);
  } catch (error) {
    io.stderr(`bench: ${error instanceof Error ? error.message : String(error)}\n\n${USAGE}\n`);
    // For `verdict`, 1 is an answer: the gate is not met.
    return args.includes('verdict') ? VERDICT_EXIT.none : 1;
  }
}
