import type { Brand } from '../core/brand.js';
import type { KitId, Lock } from '../core/lock.js';
import type { Plan } from '../core/plan.js';
import type { RenderTree } from '../core/render.js';
import type { DroppedModule } from '../core/resolve.js';
import type { Stack } from '../core/schema-parts.js';
import type { StackProfile } from '../core/stack-profile.js';
import { type Asking, askingOf } from './asking.js';
import type { InstallOutcome } from './compose-program.js';
import type { Session } from './context.js';
import type { GitState } from './git-state.js';
import type { Agent } from './init-agents.js';
import type { Settled } from './init-tools.js';
import type { ExistingConfig, NextConfig } from './project-config.js';
import { projectRoot } from './project-root.js';

/** One run of a command in a project: the session, the project folder, the kit and how it may ask. */
export interface Run {
  readonly session: Session;
  readonly root: string;
  readonly rootReal: string;
  readonly brand: Brand;
  readonly kit: KitId;
  readonly asking: Asking;
  readonly json: boolean;
}

/** The running kit's name and version, as the lock records them. */
export function kitOf({ context, info }: Pick<Session, 'context' | 'info'>): KitId {
  return { name: context.brand.npmName, version: info.version };
}

/** Starts a run of `command` in the folder the global flags name, and refuses a folder no project can be in. */
export function startRun(session: Session, command: string, asking = askingOf(session)): Run {
  const { context } = session;
  const [root, rootReal] = projectRoot(context, session.flags().cwd, command);
  return { session, root, rootReal, brand: context.brand, kit: kitOf(session), asking, json: asking.json };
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

/** Whether the resolver keeps a module, so this init installs it. */
export function isSelected(settled: Pick<Settled, 'resolution'>, moduleId: string): boolean {
  return settled.resolution.modules.some((kit) => kit.manifest.id === moduleId);
}

/**
 * The files the lock owns in the kit's hook folder, such as its stop-check bundle, which init keeps, and which go on
 * running, while their module is left out (M7 removes them).
 */
export function ownedHooks(lock: Lock | undefined, brand: Brand): string[] {
  return [...(lock?.files.keys() ?? [])].filter((file) => file.startsWith(`${brand.hookDir}/`));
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
