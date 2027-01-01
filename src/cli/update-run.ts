import type { ConflictStyle } from '../core/merge3/merge-step.js';
import type { ResolvedOptions } from '../core/options.js';
import type { ConfigAnswers, ExistingConfig } from './project-config.js';
import type { InitRun, Planned } from './init-run.js';

/** The flags of `update` itself (#40); the global ones come from the session. */
export interface UpdateFlags {
  readonly dryRun?: boolean;
  /** Write nothing, and exit 1 when update would change anything, else 2 while a sidecar or conflict waits, else 0. */
  readonly check?: boolean;
  /** Where a conflict goes: between markers in the file, the default, or in a `.rej` file beside it (ADR-0014). */
  readonly conflict?: ConflictStyle;
  /** The one project path to put back from the running kit (ADR-0014), with forward slashes. */
  readonly restore?: string;
  readonly verbose?: boolean;
}

/** What `modules enable` or `disable` changes: the modules it turns on or off, and the stop check's answer. */
export interface ModuleChoice {
  readonly ids: readonly string[];
  readonly isOn: boolean;
  readonly options?: ConfigAnswers['options'];
}

/** One run of `update`: init's run with update's flags, and every warning it printed, for `--json`. */
export interface UpdateRun extends Omit<InitRun, 'flags'> {
  readonly flags: UpdateFlags;
  /** The command the user typed, which update's title and errors name. */
  readonly command: string;
  /** What `modules` changes in the config; update itself takes the config as it is. */
  readonly choice?: ModuleChoice;
  readonly warnings: string[];
}

/**
 * What update planned, in init's shape: the config on disk, which update needs, and the one it leaves, the modules,
 * the tree and the plan, plus the kit version that wrote the lock and what the warnings read.
 */
export interface UpdatePlanned extends Planned {
  readonly existing: ExistingConfig;
  /** The kit version that wrote the lock as read, or null without a lock. */
  readonly from: string | null;
  readonly options: ResolvedOptions;
  /** The text of `.claude/settings.json` once the plan is applied, or undefined when there is none. */
  readonly settings: string | undefined;
}
