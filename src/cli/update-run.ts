import type { ConflictStyle } from '../core/merge3/merge-step.js';
import type { ResolvedOptions } from '../core/options.js';
import { GUARDS } from '../core/relaxed-rules.js';
import type { DroppedModule } from '../core/resolve.js';
import type { ConfigAnswers, ExistingConfig } from './project-config.js';
import type { Planned, Run } from './run.js';
import type { Waiting } from './update-conflicts.js';

/** The flags of `update` itself; the global ones come from the session. */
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

/** One run of `update`, with its flags and every warning it printed, for `--json`. */
export interface UpdateRun extends Run {
  readonly flags: UpdateFlags;
  /** The command the user typed, which update's title and errors name. */
  readonly command: string;
  /** What `modules` changes in the config; update itself takes the config as it is. */
  readonly choice?: ModuleChoice;
  /** The stop check's command as a yes to its question has seen it, when turning its module on asked. */
  readonly stopSeen?: string | undefined;
  readonly warnings: string[];
}

/** How an update ended, which a script reads in lines and a person on a page. */
export interface UpdatedFacts {
  readonly changed: boolean;
  readonly backup?: string | undefined;
  readonly waiting: Waiting;
  /** The steps for the person, without those about files that wait; none where nothing changed. */
  readonly steps: readonly string[];
  /** The parts that stay off although they were turned on. */
  readonly staysOff: readonly DroppedModule[];
  readonly choice?: ModuleChoice | undefined;
  /** Whether the stop check was turned on and still runs nothing, without a command or a yes to it. */
  readonly stopRunsNothing?: boolean;
  /** Whether the folder is in no git repository, so that nothing can be committed; only a page asks git. */
  readonly noGit?: boolean;
  /** Whether work lay open before the update, which one commit of everything would take along; only a page asks git. */
  readonly openWork?: boolean;
}

/** Whether the person asked for the guards to go, as `parts off safety` does. */
export function turnsGuardsOff({ choice }: Pick<UpdatedFacts, 'choice'>): boolean {
  return choice?.isOn === false && choice.ids.includes(GUARDS);
}

/** What update planned, in init's shape, with what only update's report and warnings read. */
export interface UpdatePlanned extends Planned {
  readonly existing: ExistingConfig;
  /** The kit version that wrote the lock as read, or null without a lock. */
  readonly from: string | null;
  readonly options: ResolvedOptions;
  /** The text of `.claude/settings.json` once the plan is applied, or undefined when there is none. */
  readonly settings: string | undefined;
}
