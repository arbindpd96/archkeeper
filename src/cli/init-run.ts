import type { CodingAgent } from '../core/agents.js';
import type { LintLeft } from './init-lint.js';
import type { ConfigAnswers } from './project-config.js';
import type { Planned, Run } from './run.js';

/** The flags of `init` itself; the global ones come from the session. */
export interface InitFlags {
  readonly preset?: string;
  readonly modules?: string;
  readonly stack?: string;
  readonly dryRun?: boolean;
  readonly verbose?: boolean;
  /** Turn on the stop check with the detected test command, which a scripted run sets only when asked. */
  readonly stopCheck?: boolean;
  /** The tools to compose with, `superpowers`, `speckit` or both: the answer to init's offer, from a script too. */
  readonly with?: string;
  /** Install Superpowers without a question: the yes a scripted run gives, which `--yes` alone never is. */
  readonly installSuperpowers?: boolean;
  /** The other coding agents to set up for, read from `--agents` as the flags are parsed. */
  readonly agents?: readonly CodingAgent[];
  /** The permission preset, `strict`, `normal` or `relaxed`, which the config records (ADR-0023). */
  readonly permissions?: string;
  /** Ask a newcomer's plain questions instead of the usual ones, and add a guided first task. */
  readonly guided?: boolean;
}

/** One run of `init`, with its flags. */
export interface InitRun extends Run {
  readonly flags: InitFlags;
  /** Whether a person reads along, as `screenFor` decides it; `asking.interactive` says whether they can answer. */
  readonly inPerson: boolean;
  /** Whether the person typed `--stop-check`, a yes to the command; an answer that only turns the check on is none. */
  readonly agreesByFlag: boolean;
  /** Module options the run's answers record in the config, such as what the person is building. */
  readonly options?: ConfigAnswers['options'];
}

/** What init planned, with the linter configs it leaves out, whose settings it prints as a suggestion. */
export interface InitPlanned extends Planned {
  readonly lintLeft: readonly LintLeft[];
  /** The stop check's command as a yes to its question has seen it. */
  readonly stopSeen: string | undefined;
}
