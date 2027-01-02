/** With the kit installed, or the same project without it. */
export type Arm = 'with' | 'without';

/** One JSON object of Claude Code's `--output-format stream-json`. */
export type StreamEvent = Readonly<Record<string, unknown>>;

/** A finished hook as the stream's `hook_response` events report it: the run's hook log. */
export interface HookEntry {
  readonly event: string;
  readonly name: string;
  readonly outcome: string;
  readonly exitCode: number | null;
  readonly stdout: string;
}

/** A tool call Claude made, in the order of the stream. */
export interface ToolUse {
  readonly name: string;
  readonly input: Readonly<Record<string, unknown>>;
}

/** Tokens of every model call of a run. */
export interface Tokens {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheCreation: number;
}

/** How a run ended, from the stream's last `result` event. */
export interface RunResult {
  readonly subtype: string;
  readonly isError: boolean;
  /** Undefined when the event names no usable cost, so the budget never counts it as free. */
  readonly costUsd: number | undefined;
  readonly tokens: Tokens;
  readonly turns: number;
  readonly durationMs: number;
}

/** Everything the harness reads from one run's stream. */
export interface Transcript {
  readonly events: readonly StreamEvent[];
  readonly malformedLines: number;
  readonly claudeVersion: string | undefined;
  readonly model: string | undefined;
  readonly hooks: readonly HookEntry[];
  readonly toolUses: readonly ToolUse[];
  /** Whether a session id says that a person wrote the stream by hand, so nothing in it is a result. */
  readonly madeUp: boolean;
  readonly finalText: string;
  readonly result: RunResult | undefined;
}

/** What a grader may look at: the project as the run left it, and the run's transcript. */
export interface GradeInput {
  readonly projectDir: string;
  readonly transcript: Transcript;
}

/** One yes-or-no question a grader answers about a run. */
export interface Check {
  readonly name: string;
  readonly pass: boolean;
}

/** Grades a run by fixed rules, never by asking a model: the same input always gives the same checks (ADR-0018). */
export type Grader = (input: GradeInput) => readonly Check[];

/** A task both arms get: `benchmarks/scenarios/<id>/scenario.ts` exports one, and `scenarios/index.ts` lists them. */
export interface Scenario {
  readonly id: string;
  /** The folder in `examples/` the run starts from. */
  readonly fixture: string;
  readonly preset: string;
  readonly prompt: string;
  /** Every request of a run over several sessions, in order, each typed into a new one; `prompt` is then the first. */
  readonly steps?: readonly string[];
  /** The tools Claude may use without a prompt, equal in both arms; any other call that would ask is denied. */
  readonly allowedTools: readonly string[];
  readonly grade: Grader;
}

/** A version of the kit as people install it, unpacked. */
export interface PublishedKit {
  readonly version: string;
  /** The checksum of its tarball, written as npm writes it: `sha512-` and base64. */
  readonly integrity: string;
  /** The path of its command-line program. */
  readonly cli: string;
}

/** A run's throwaway copy of a fixture, and the environment its programs get. */
export interface Project {
  readonly dir: string;
  readonly env: NodeJS.ProcessEnv;
}

/** One session to hold: one request of a scenario, in one arm, in the project made for the run. */
export interface SessionRequest {
  readonly scenario: Scenario;
  readonly arm: Arm;
  readonly project: Project;
  readonly prompt: string;
  /** The session's place in its run, from 1. */
  readonly step: number;
  /** The most the session may spend: what the run's earlier sessions left. */
  readonly capUsd: number;
}

/** A session's stream-json output, and how the program that held it ended. */
export interface SessionEnd {
  readonly stream: string;
  /** What the program's error output is about. Never its words, since the log is public. */
  readonly problem?: string | undefined;
  /** What ended the program before it was done, such as a timeout or a signal. */
  readonly killed?: string | undefined;
  readonly exitCode?: number | undefined;
}

/** Holds a session and returns how it ended. */
export type Session = (request: SessionRequest) => SessionEnd;

/** One line of the results file. The conversation goes to a file of its own. */
export interface RunRecord {
  /** 2 since a line says `paidBy`, `kit` and `steps`. The verdict reads 1 too. */
  readonly schema: 2;
  /** `dev` lines are for learning only, so no verdict takes them. */
  readonly mode: 'dry' | 'live' | 'dev';
  /** Whether the session was written by hand: such a line may never pass as a result. */
  readonly madeUp: boolean;
  /** What paid for the session: a Claude plan or an API key, or null in a dry run. */
  readonly paidBy: 'plan' | 'key' | null;
  /** The day the session ended, in UTC, such as `2027-01-10`. */
  readonly date: string;
  /** An id made once per start of the benchmark, so that joined files can be told apart. */
  readonly start: string;
  /** How many runs per arm the start set out to do, whether it got there or not. */
  readonly plannedRuns: number;
  readonly scenario: string;
  readonly arm: Arm;
  readonly run: number;
  /** How many sessions the run held. The numbers below are their sums. */
  readonly steps: number;
  readonly counted: boolean;
  /** Why the run does not count, or null when it does. */
  readonly reason: string | null;
  readonly checks: readonly Check[];
  readonly hooks: readonly Omit<HookEntry, 'stdout'>[];
  /** How often Claude called each tool, by name and without what it asked of it. */
  readonly tools: Readonly<Record<string, number>>;
  /** The `subtype` of the last result, or `account_limit` when the plan's or the key's own limit ended the run. */
  readonly ended: string | null;
  readonly costUsd: number | null;
  readonly tokens: Tokens | null;
  readonly turns: number | null;
  readonly durationMs: number | null;
  /** What the budget took for the run: `costUsd`, or the most a run may take when the session failed. */
  readonly chargedUsd: number;
  readonly model: string | null;
  readonly claudeVersion: string | null;
  /** The published version under test, or null when the kit was built from `commit`. */
  readonly kit: string | null;
  /** That version's checksum, as `npm view <package>@<version> dist.integrity` prints it, or null without one. */
  readonly kitIntegrity: string | null;
  /** The commit the harness ran from. */
  readonly commit: string;
}
