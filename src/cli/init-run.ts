import type { Brand } from '../core/brand.js';
import type { KitId, Lock } from '../core/lock.js';
import type { Plan } from '../core/plan.js';
import type { RenderTree } from '../core/render.js';
import type { DroppedModule } from '../core/resolve.js';
import type { SkillSource } from '../core/config-schema.js';
import type { SlashClash } from '../core/slash-skills.js';
import type { Stack } from '../core/schema-parts.js';
import type { StackProfile } from '../core/stack-profile.js';
import type { InstallOutcome } from './compose-program.js';
import type { Session } from './context.js';
import type { GitState } from './git-state.js';
import type { Agent } from './init-agents.js';
import type { Asking } from './init-answers.js';
import type { ConfigAnswers, ExistingConfig, NextConfig } from './init-config.js';
import type { LintLeft } from './init-lint.js';
import type { Settled } from './init-tools.js';
import { readConfined } from './project-files.js';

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
  /** The permission preset, `strict` or `normal`, which the config records (ADR-0023). */
  readonly permissions?: string;
  /** Ask a newcomer's plain questions instead of the usual ones, and add a guided first task. */
  readonly guided?: boolean;
}

/** One run of `init`: the session, its flags, the project folder, the kit and how it may ask. */
export interface InitRun {
  readonly session: Session;
  readonly flags: InitFlags;
  readonly root: string;
  readonly rootReal: string;
  readonly brand: Brand;
  readonly kit: KitId;
  readonly asking: Asking;
  readonly json: boolean;
  /** Module options the run's answers record in the config, such as what the person is building. */
  readonly options?: ConfigAnswers['options'];
}

/** The folders the hooks take project tools from that may hold tools the user never installed (#37, #38). */
export interface ShippedFolders {
  readonly folders: readonly string[];
  /** True when git tracks files in each of them; false when git gave no answer, so each simply exists. */
  readonly tracked: boolean;
}

/** What init planned: the detected stack, the config before and after, the modules, the tree and the plan. */
export interface Planned {
  readonly profile: StackProfile;
  readonly existing: ExistingConfig | undefined;
  readonly next: NextConfig;
  readonly stack: readonly Stack[];
  readonly modules: readonly string[];
  /** The modules the resolver left out, each with the reason init shows. */
  readonly dropped: readonly DroppedModule[];
  readonly tree: RenderTree;
  /** The short slash commands that the user has too; the tree holds no kit skill for one the user had first. */
  readonly slashClashes: readonly SlashClash[];
  /** The install plan, the config included when it changes. */
  readonly plan: Plan;
  /**
   * The project paths applying the plan writes, from the apply's own list (`plannedWrites`): files, the config, the
   * lock when its text changes and missing base blobs. Any of them needs a yes (#27).
   */
  readonly written: readonly string[];
  /** The lock as this run found it, undefined without one. */
  readonly previousLock: Lock | undefined;
  /** The format of the lock on disk, undefined without one. */
  readonly lockFormat: number | undefined;
  /** The optOut entries the lock does not record yet, as `<module>: <entry>`, which init warns about once. */
  readonly optedOut: readonly string[];
  /** The other coding agents this init run names, by flag or answer, which its report covers; update names none. */
  readonly agents?: readonly Agent[];
  /** How the offer to install Spec Kit ended, before this plan was made; undefined when there was none. */
  readonly specKit?: InstallOutcome | undefined;
  /** What git said before Spec Kit ran, since its own new files would make every project look changed. */
  readonly gitBefore?: GitState | undefined;
  /** How the offer to install Superpowers ended, once the plan is applied; undefined when there was none. */
  readonly superpowers?: InstallOutcome | undefined;
  /**
   * The hook files the previous lock owns, such as `<hook dir>/stop-check.mjs`, which stay, and still run, when their
   * module is now left out.
   */
  readonly hooksKept: readonly string[];
  /**
   * The folders the hooks take project tools from, of `node_modules` and `.venv`, that hold files git tracks, or,
   * where git gives no answer, that exist.
   */
  readonly shipped: ShippedFolders;
  /**
   * The settings file that turns on Claude Code's sandbox, as init names it, while format-on-edit or the stop check runs
   * project tools, which hooks run outside the sandbox with the user's full access; undefined otherwise.
   */
  readonly sandboxOnIn: string | undefined;
  /** The Next step of a stop check that stays off because the user did not agree to its command (ADR-0015). */
  readonly stopCheckOff?: string | undefined;
}

/** What init planned, with the linter configs it leaves out, whose settings it prints as a suggestion. */
export interface InitPlanned extends Planned {
  readonly lintLeft: readonly LintLeft[];
}

/** Whether the resolver keeps a module, so this init installs it. */
export function isSelected(settled: Pick<Settled, 'resolution'>, moduleId: string): boolean {
  return settled.resolution.modules.some((kit) => kit.manifest.id === moduleId);
}

/**
 * Whether a module's hook runs once init is done: the module is selected, or the previous lock still owns its bundle,
 * `<hook dir>/<module>.mjs`, which init keeps while the module is left out, since it removes nothing it installed.
 */
export function hookRuns(
  planned: Pick<Planned, 'modules' | 'hooksKept'>,
  moduleId: string,
  brand: Brand,
): boolean {
  return planned.modules.includes(moduleId) || planned.hooksKept.includes(`${brand.hookDir}/${moduleId}.mjs`);
}

/** A project file's text, or undefined when it is absent or not a regular text file. */
export function textAt(rootReal: string, file: string): string | undefined {
  const state = readConfined(rootReal, file, 'read for the plan');
  return state?.kind === 'file' ? state.content : undefined;
}
