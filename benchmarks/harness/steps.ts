import { ACCOUNT_LIMIT, endedByAccount } from './account-limit.js';
import { endedAtLimit, invalidReason } from './hook-log.js';
import { parseTranscript } from './transcript.js';
import type {
  Arm,
  Project,
  RunResult,
  Scenario,
  Session,
  SessionEnd,
  SessionRequest,
  StreamEvent,
  Tokens,
  Transcript,
} from './types.js';

const COST_LIMIT = 'error_max_budget_usd';

/** What the sessions of every run share. */
export interface Holding {
  readonly session: Session;
  /** The most a run may spend, all its sessions together. */
  readonly perRunUsd: number;
  /** The pinned Claude Code version; a run on any other does not count. */
  readonly claudeVersion?: string | undefined;
  readonly progress: (text: string) => void;
}

/** What one session of a run was asked, and all it printed. */
export interface HeldSession {
  readonly prompt: string;
  readonly events: readonly StreamEvent[];
}

/** A run once its sessions have ended, before it is graded. */
export interface HeldRun {
  /** All sessions as one: their events joined, their numbers summed. */
  readonly transcript: Transcript;
  readonly sessions: readonly HeldSession[];
  /** How many sessions were held. Fewer than planned when one failed or nothing was left to spend. */
  readonly steps: number;
  readonly ended: string | null;
  /** Why the run does not count, if it does not. */
  readonly reason: string | undefined;
  readonly failed: boolean;
}

/** The requests of a run, one per session. Throws when `prompt` and `steps` disagree about the first. */
export function requestsOf({
  id,
  prompt,
  steps,
}: Pick<Scenario, 'id' | 'prompt' | 'steps'>): readonly string[] {
  if (steps === undefined) return [prompt];
  if (steps[0] !== prompt) throw new Error(`${id}: the first of its steps has to be its prompt.`);
  return steps;
}

const hasFailed = ({ killed, exitCode }: SessionEnd): boolean =>
  killed !== undefined || (exitCode ?? 0) !== 0;

function failureReason(end: SessionEnd, transcript: Transcript): string | undefined {
  if (endedByAccount(transcript)) return "the account's limit was reached";
  if (end.killed !== undefined) return `the session was killed: ${end.killed}`;
  // A run that reached its own limit may exit non-zero; the docs don't say. It counts, or the arm would look better.
  if (!hasFailed(end) || endedAtLimit(transcript)) return undefined;
  return `Claude Code exited with code ${String(end.exitCode)}`;
}

function versionProblem({ claudeVersion }: Holding, transcript: Transcript): string | undefined {
  if (claudeVersion === undefined || claudeVersion === transcript.claudeVersion) return undefined;
  return `Claude Code is not the pinned version ${claudeVersion}`;
}

const sumOf = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0);

function totalOf(sessions: readonly Transcript[]): RunResult | undefined {
  const results = sessions.flatMap(({ result }) => result ?? []);
  const last = results.at(-1);
  if (last === undefined) return undefined;
  const costs = results.flatMap(({ costUsd }) => costUsd ?? []);
  // A session that names no tokens or no time reads as 0. One such session makes the whole run's sum unknown.
  const allNamed = (values: readonly number[]): boolean =>
    values.length === sessions.length && !values.includes(0);
  const hasTokens = allNamed(results.map((result) => sumOf(Object.values<number>({ ...result.tokens }))));
  const tokens = (kind: keyof Tokens): number =>
    hasTokens ? sumOf(results.map((result) => result.tokens[kind])) : 0;
  const times = results.map(({ durationMs }) => durationMs);
  return {
    ...last,
    // A sum without one of the sessions would pass for the whole cost.
    costUsd: costs.length === sessions.length ? sumOf(costs) : undefined,
    tokens: {
      input: tokens('input'),
      output: tokens('output'),
      cacheRead: tokens('cacheRead'),
      cacheCreation: tokens('cacheCreation'),
    },
    turns: sumOf(results.map(({ turns }) => turns)),
    durationMs: allNamed(times) ? sumOf(times) : 0,
  };
}

function joined(sessions: readonly Transcript[]): Transcript {
  return {
    events: sessions.flatMap(({ events }) => events),
    malformedLines: sumOf(sessions.map(({ malformedLines }) => malformedLines)),
    claudeVersion: sessions.at(-1)?.claudeVersion,
    model: sessions.at(-1)?.model,
    hooks: sessions.flatMap(({ hooks }) => hooks),
    toolUses: sessions.flatMap(({ toolUses }) => toolUses),
    madeUp: sessions.some(({ madeUp }) => madeUp),
    finalText: sessions.at(-1)?.finalText ?? '',
    result: totalOf(sessions),
  };
}

interface Step {
  readonly transcript: Transcript;
  readonly reason: string | undefined;
  readonly failed: boolean;
}

const NO_COST = 'Claude Code named no cost, so nobody knows what the next session may spend';

function judged(holding: Holding, { arm, step }: SessionRequest, end: SessionEnd, planned: number): Step {
  if (end.problem !== undefined) holding.progress(`  Claude Code wrote an error about ${end.problem}.`);
  const transcript = parseTranscript(end.stream);
  const reason =
    failureReason(end, transcript) ??
    invalidReason(arm, transcript) ??
    versionProblem(holding, transcript) ??
    (step < planned && transcript.result?.costUsd === undefined ? NO_COST : undefined);
  return {
    transcript,
    reason: reason === undefined || planned === 1 ? reason : `session ${String(step)}: ${reason}`,
    failed: hasFailed(end),
  };
}

// What is left for the next session, or 0 when the run has to end here.
function leftAfter({ transcript: { result }, reason }: Step, capUsd: number): number {
  if (reason !== undefined || result?.costUsd === undefined || result.subtype === COST_LIMIT) return 0;
  return Number(Math.max(0, capUsd - result.costUsd).toFixed(4));
}

function endOf(held: readonly Step[], planned: number): string | null {
  const last = held.at(-1);
  if (last === undefined) return null;
  if (endedByAccount(last.transcript)) return ACCOUNT_LIMIT;
  if (last.reason === undefined && held.length < planned) return COST_LIMIT;
  return last.transcript.result?.subtype ?? null;
}

/**
 * Holds the sessions of one run one after another in the same project and home folder.
 * They share the run's cost limit. The first that does not count ends the run.
 */
export function holdRun(holding: Holding, scenario: Scenario, arm: Arm, project: Project): HeldRun {
  const requests = requestsOf(scenario);
  const held: Step[] = [];
  let capUsd = holding.perRunUsd;
  for (const [index, prompt] of requests.entries()) {
    if (capUsd === 0) break;
    const request = { scenario, arm, project, prompt, step: index + 1, capUsd };
    const step = judged(holding, request, holding.session(request), requests.length);
    held.push(step);
    capUsd = leftAfter(step, capUsd);
  }
  return {
    transcript: joined(held.map(({ transcript }) => transcript)),
    sessions: held.map(({ transcript: { events } }, index) => ({ prompt: requests[index] ?? '', events })),
    steps: held.length,
    ended: endOf(held, requests.length),
    reason: held.at(-1)?.reason,
    failed: held.some(({ failed }) => failed),
  };
}
