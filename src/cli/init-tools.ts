import { directDependencies } from '../core/direct-dependencies.js';
import type { ProblemReport } from '../core/errors.js';
import { detectedTools, formatTools } from '../core/format-tools.js';
import { resolveOptions, type ResolvedOptions } from '../core/options.js';
import { type Resolution, resolveModules } from '../core/resolve.js';
import type { Stack } from '../core/schema-parts.js';
import type { StackProfile } from '../core/stack-profile.js';
import { CANCELLED, type Cancelled } from './cancelled.js';
import { chooseCompose } from './init-compose.js';
import { type ConfigAnswers, type ExistingConfig, nextConfig, type NextConfig } from './project-config.js';
import type { InitRun } from './init-run.js';
import { stopCheckOptions } from './init-stop-check.js';
import { projectView } from './project-view.js';
import { checkCommandOptions } from './relaxed-checks.js';
import { isSelected, type Run } from './run.js';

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
}

/**
 * Settles the config and modules from `answers` without asking: the config they leave, the stack in effect and its
 * detected tools, the options over each module's defaults, and the modules the resolver keeps and leaves out.
 */
export function settle(
  run: Pick<Run, 'session' | 'kit' | 'brand' | 'rootReal'>,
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
  const request = { preset: answers.preset, stack, add, remove, options, tools, dependencies };
  const resolution = resolveModules(request, catalog, run.brand);
  return { next, stack, tools, options, resolution, warnings: [...next.warnings, ...warnings] };
}

/**
 * The tools format-on-edit runs for the stacks in effect, to record while the module is selected and the config sets
 * neither list; undefined otherwise. The hook runs only what the config records, and a value the config has, even an
 * empty list, is the user's and stays as it is.
 */
export function recordedTools(settled: Settled, profile: StackProfile): ConfigAnswers['options'] {
  const own = settled.next.config.options[FORMAT_ON_EDIT] ?? {};
  const set = Object.hasOwn(own, 'formatters') || Object.hasOwn(own, 'linters');
  if (!isSelected(settled, FORMAT_ON_EDIT) || set) return undefined;
  const { formatters, linters } = formatTools(profile, settled.stack);
  return { [FORMAT_ON_EDIT]: { formatters: [...formatters], linters: [...linters] } };
}

/**
 * Settles the config init leaves and the modules it installs (#27, #37, #38, #39): the compose choice, as
 * `chooseCompose` gives it right after the preset, the stack in effect, the tools detection found for it, the
 * config's options over each module's defaults, and the modules the resolver keeps and leaves out. When
 * format-on-edit is selected and the config sets neither of its tool lists, the config records the tools it runs for
 * the stacks in effect; the stop check's command is recorded as `stopCheckOptions` says, and the relaxed preset's
 * commands as `checkCommandOptions` does. The compose choice and the stop check may ask; CANCELLED when the user
 * cancels a question.
 */
export async function settleModules(
  run: InitRun,
  profile: StackProfile,
  existing: ExistingConfig | undefined,
  answers: ConfigAnswers,
): Promise<Settled | Cancelled> {
  const compose = await chooseCompose(run, existing);
  if (compose === CANCELLED) return CANCELLED;
  const answered = compose === undefined ? answers : { ...answers, compose };
  const settled = settle(run, profile, existing, answered);
  const stopCheck = await stopCheckOptions(run, settled, profile);
  if (stopCheck === CANCELLED) return CANCELLED;
  const checks = checkCommandOptions(run, settled, profile);
  const options = { ...recordedTools(settled, profile), ...stopCheck, ...checks };
  if (Object.keys(options).length === 0) return settled;
  return settle(run, profile, existing, { ...answered, options: { ...answered.options, ...options } });
}
