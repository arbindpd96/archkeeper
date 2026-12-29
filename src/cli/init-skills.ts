import { existsSync } from 'node:fs';
import path from 'node:path';
import type { Brand } from '../core/brand.js';
import { SKILL_SOURCES, type SkillSource } from '../core/config-schema.js';
import { UsageError } from '../core/errors.js';
import { UNOWNABLE } from '../core/plan-types.js';
import {
  isSkillCopy,
  pluginCommands,
  projectSkillName,
  removedCopies,
  skillsPluginId,
} from '../core/skill-delivery.js';
import { quoted } from '../core/text.js';
import { realOrUndefined } from '../hooks/runtime/project.js';
import type { InitRun, Planned } from './init-run.js';
import { regularFiles } from './project-files.js';

type SkillPlan = Pick<Planned, 'next' | 'plan' | 'tree'>;
type SkillRun = Pick<InitRun, 'rootReal' | 'brand' | 'session'>;

/** Reads `--skills local` or `--skills plugin`; anything else names the flag to fix. */
export function skillsFlag(value: string): SkillSource {
  const source = SKILL_SOURCES.find((one) => one === value);
  if (source !== undefined) return source;
  throw new UsageError({
    file: '--skills',
    location: '',
    problem: `${quoted(value)} is no place the skills can come from`,
    hint: `pass ${SKILL_SOURCES.join(' or ')}`,
  });
}

// A skill of the user's own that the kit never wrote has no base, so it is no copy of the kit's.
function keptCopies({ plan, tree }: SkillPlan): string[] {
  return plan.ops
    .filter(({ kind, path, reason }) => kind !== 'delete' && isSkillCopy(path) && reason !== UNOWNABLE)
    .map(({ path }) => path)
    .filter((path) => !tree.has(path) && typeof plan.lock.files.get(path)?.base === 'string');
}

function keptWarning(path: string, brand: Brand): string {
  const skill = projectSkillName(path);
  const twice =
    skill === undefined
      ? ''
      : `; with the plugin you have it twice, as /${skill} and /${brand.pluginName}:${skill}`;
  return `${path} is not as the kit wrote it, so it stays${twice}. Delete it if you don't need your changes`;
}

// One path for each real file that is there: with linked skill folders the plan names one file twice.
function realFiles(rootReal: string, files: readonly string[]): string[] {
  const byReal = new Map<string, string>();
  for (const file of files) {
    const real = realOrUndefined(path.join(rootReal, ...file.split('/')));
    if (real !== undefined && !byReal.has(real)) byReal.set(real, file);
  }
  return [...byReal.values()];
}

function removalWarning(count: number, brand: Brand): string {
  return (
    `the skills now come from the ${skillsPluginId(brand)} plugin, so ${String(count)} unchanged skill ` +
    `${count === 1 ? 'file goes' : 'files go'} from this project; each person has to install the plugin, and ` +
    'Codex, Cursor, GitHub Copilot and Gemini CLI, which cannot load it, lose these skills'
  );
}

// The files beside a skill that goes, such as the user's own notes, which nothing names once it is no skill any more.
function besideWarnings({ plan }: SkillPlan, rootReal: string, gone: readonly string[]): string[] {
  const beside = gone
    .flatMap((file) => regularFiles(rootReal, path.posix.dirname(file), 'read for the plan'))
    .filter((file) => plan.writes.get(file) !== null);
  if (beside.length === 0) return [];
  const [stays, them] = beside.length === 1 ? ['stays', 'it'] : ['stay', 'them'];
  return [`${beside.join(', ')} ${stays}, though the skill beside ${them} goes`];
}

// With the lock lost, or never written, the kit cannot tell its own copy from the user's skill of that name.
function unrecordedWarnings({ plan }: SkillPlan, { rootReal, session }: SkillRun): string[] {
  const known = new Set(plan.ops.map((op) => op.path));
  const copies = [...session.catalog.modules.values()]
    .flatMap(({ manifest }) => manifest.files.map(({ to }) => to))
    .filter((file) => isSkillCopy(file) && !known.has(file));
  const files = [...new Set(copies)].filter((file) => existsSync(path.join(rootReal, ...file.split('/'))));
  if (files.length === 0) return [];
  const [stay, need] = files.length === 1 ? ['it stays', 'it if you'] : ['they stay', 'what you'];
  return [
    `the lock does not say that the kit wrote ${files.join(', ')}, so ${stay} beside the plugin's; delete ${need} don't need`,
  ];
}

/**
 * What a user should know before the plugin brings the skills: how many copies the plan takes out of the project and
 * who loses them, what stays beside them, each copy that stays because it was changed, and those no lock vouches for.
 * None while the skills come from the project.
 */
export function skillWarnings(planned: SkillPlan, run: SkillRun): string[] {
  const { skills } = planned.next.config;
  if (skills === 'local') return [];
  const gone = realFiles(run.rootReal, removedCopies(planned.plan.ops, skills));
  return [
    ...(gone.length === 0 ? [] : [removalWarning(gone.length, run.brand)]),
    ...besideWarnings(planned, run.rootReal, gone),
    ...keptCopies(planned).map((path) => keptWarning(path, run.brand)),
    ...unrecordedWarnings(planned, run),
  ];
}

/** Whether the skills come from the plugin, and Claude Code has no record of it for this project or this user. */
export function lacksPlugin(
  { rootReal, brand, session: { context } }: SkillRun,
  { next }: Pick<Planned, 'next'>,
): boolean {
  if (next.config.skills === 'local') return false;
  return context.pluginsFor(rootReal, context.home).installed(skillsPluginId(brand)) === undefined;
}

/** The step that brings the plugin with the skills, which the user runs before a restart: the kit starts nothing for it. */
export function pluginSteps({ next }: Pick<Planned, 'next'>, brand: Brand): string[] {
  if (next.config.skills === 'local') return [];
  const [add, install] = pluginCommands(brand);
  return [`Each person adds the plugin with the skills: ${add}, then ${install}`];
}

/** The step that starts a feature with the plugin's skill, after the restart that loads the plugin. */
export function pluginFeatureSteps(
  { next, modules }: Pick<Planned, 'next' | 'modules'>,
  brand: Brand,
): string[] {
  if (next.config.skills === 'local' || !modules.includes('feature-memory')) return [];
  return [`In Claude Code, run /${brand.pluginName}:new-feature <name> to start your first feature.`];
}
