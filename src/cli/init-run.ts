import type { SkillSource } from '../core/config-schema.js';
import type { Agent } from './init-agents.js';
import type { LintLeft } from './init-lint.js';
import type { ConfigAnswers } from './project-config.js';
import type { Planned, Run } from './run.js';

/** The flags of `init` itself (#27); the global ones come from the session. */
export interface InitFlags {
  readonly preset?: string;
  readonly modules?: string;
  readonly stack?: string;
  readonly dryRun?: boolean;
  readonly verbose?: boolean;
  /** Turn on the stop check with the detected test command (#38), which a scripted run sets only when asked. */
  readonly stopCheck?: boolean;
  /** The tools to compose with, `superpowers`, `speckit` or both (#39): the answer to init's offer, from a script too. */
  readonly with?: string;
  /** Install Superpowers without a question: the yes a scripted run gives, which `--yes` alone never is. */
  readonly installSuperpowers?: boolean;
  /** The other coding agents to set up for, read from `--agents` as the flags are parsed. */
  readonly agents?: readonly Agent[];
  /** Where Claude Code gets the kit's skills, read from `--skills` as the flags are parsed. */
  readonly skills?: SkillSource;
  /** Whether to offer the plugin to everyone who works on the project: the answer to init's question, from a script too. */
  readonly offerPlugin?: boolean;
  /** The permission preset, `strict`, `normal` or `relaxed`, which the config records (ADR-0023). */
  readonly permissions?: string;
  /** Ask a newcomer's plain questions instead of the usual ones, and add a guided first task. */
  readonly guided?: boolean;
}

/** One run of `init`, with its flags. */
export interface InitRun extends Run {
  readonly flags: InitFlags;
  /** Module options the run's answers record in the config, such as what the person is building. */
  readonly options?: ConfigAnswers['options'];
}

/** What init planned, with the linter configs it leaves out, whose settings it prints as a suggestion. */
export interface InitPlanned extends Planned {
  readonly lintLeft: readonly LintLeft[];
}
