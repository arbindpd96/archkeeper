import { directDependencies } from '../core/direct-dependencies.js';
import type { ProblemReport } from '../core/errors.js';
import { detectedTools, formatTools } from '../core/format-tools.js';
import { resolveOptions, type ResolvedOptions } from '../core/options.js';
import { type Resolution, resolveModules, type SourceStacks } from '../core/resolve.js';
import type { Stack } from '../core/schema-parts.js';
import type { StackProfile } from '../core/stack-profile.js';
import { CANCELLED, type Cancelled } from './cancelled.js';
import { composeChoice } from './init-compose.js';
import { type ConfigAnswers, type ExistingConfig, nextConfig, type NextConfig } from './project-config.js';
import type { InitRun } from './init-run.js';
import { chooseStopCheck } from './init-stop-check.js';
import { projectView } from './project-view.js';
import { checkCommandOptions } from './relaxed-checks.js';
import { isSelected, type Run } from './run.js';
import { type SourceRun, sourceStacksFor } from './source-stacks.js';

const FORMAT_ON_EDIT = 'format-on-edit';

/** What init settles before it renders: the config it leaves, the stack in effect, its tools, the options and modules. */
export interface Settled {
  readonly next: NextConfig;
  readonly stack: readonly Stack[];
  /** The detected tools of the stacks in effect, which a module's or a file's `when.tools` reads. */
  readonly tools: readonly string[];
  readonly options: ResolvedOptions;
  readonly resolution: Resolution;
  /** The config's warnings, then those of its options. */
  readonly warnings: readonly ProblemReport[];
  /** The stop check's command as a yes to its question has seen it. */
  readonly stopSeen?: string | undefined;
}

/** Settles the config and the modules from `answers`, without asking. */
export function settle(
  run: Pick<Run, 'session'> & SourceRun,
  profile: StackProfile,
  existing: ExistingConfig | undefined,
  answers: ConfigAnswers,
): Settled {
  const { catalog } = run.session;
  const next = nextConfig(existing, answers, run.kit.version, run.brand);
  const stack = next.config.stack ?? profile.stack;
  const tools = detectedTools(profile, stack);
  const { options, warnings } = resolveOptions(next.config, catalog, run.brand);
  const { add, remove } = next.config.modules;
  const dependencies = directDependencies(projectView(run.rootReal));
  const sourceStacks = (id: string): SourceStacks => sourceStacksFor(run, id);
  const request = { preset: answers.preset, stack, add, remove, options, tools, dependencies, sourceStacks };
  const resolution = resolveModules(request, catalog, run.brand);
  return { next, stack, tools, options, resolution, warnings: [...next.warnings, ...warnings] };
}

/**
 * The tools for format-on-edit to record, since its hook runs only what the config names; undefined records nothing.
 * A list the config has, even an empty one, is the user's and stays.
 */
export function recordedTools(settled: Settled, profile: StackProfile): ConfigAnswers['options'] {
  const own = settled.next.config.options[FORMAT_ON_EDIT] ?? {};
  const set = Object.hasOwn(own, 'formatters') || Object.hasOwn(own, 'linters');
  if (!isSelected(settled, FORMAT_ON_EDIT) || set) return undefined;
  const { formatters, linters } = formatTools(profile, settled.stack);
  return { [FORMAT_ON_EDIT]: { formatters: [...formatters], linters: [...linters] } };
}

/** Settles the config and the modules as {@link settle} does, asking about the stop check first. */
export async function settleModules(
  run: InitRun,
  profile: StackProfile,
  existing: ExistingConfig | undefined,
  answers: ConfigAnswers,
): Promise<Settled | Cancelled> {
  const compose = composeChoice(run, existing);
  const answered = compose === undefined ? answers : { ...answers, compose };
  const settling = { ...run, untrackedCounts: true };
  const settled = settle(settling, profile, existing, answered);
  const stopCheck = await chooseStopCheck(run, settled, profile);
  if (stopCheck === CANCELLED) return CANCELLED;
  const checks = checkCommandOptions(run, settled, profile);
  const options = { ...recordedTools(settled, profile), ...stopCheck.options, ...checks };
  if (Object.keys(options).length === 0) return settled;
  const all = { ...answered, options: { ...answered.options, ...options } };
  return { ...settle(settling, profile, existing, all), stopSeen: stopCheck.seen };
}
