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
import type { Planned } from './init-run.js';

type SkillPlan = Pick<Planned, 'next' | 'plan' | 'tree'>;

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

/**
 * What a user should know before the plugin brings the skills: how many copies the plan takes out of the project and
 * who loses them, and each copy that stays because it was changed. None while the skills come from the project.
 */
export function skillWarnings(planned: SkillPlan, brand: Brand): string[] {
  const { skills } = planned.next.config;
  if (skills === 'local') return [];
  const count = removedCopies(planned.plan.ops, skills).length;
  const removal =
    `the skills now come from the ${skillsPluginId(brand)} plugin, so ${String(count)} unchanged skill ` +
    `${count === 1 ? 'file goes' : 'files go'} from this project; each person has to install the plugin, and ` +
    'Codex, Cursor, GitHub Copilot and Gemini CLI, which cannot load it, lose these skills';
  return [...(count === 0 ? [] : [removal]), ...keptCopies(planned).map((path) => keptWarning(path, brand))];
}

/** The steps that bring the skills from the plugin, which the user runs: the kit starts nothing for them. */
export function pluginSteps({ next, modules }: Pick<Planned, 'next' | 'modules'>, brand: Brand): string[] {
  if (next.config.skills === 'local') return [];
  const [add, install] = pluginCommands(brand);
  const adding = `Each person adds the plugin with the skills: ${add}, then ${install}`;
  if (!modules.includes('feature-memory')) return [adding];
  return [
    adding,
    `Restart Claude Code after that, and run /${brand.pluginName}:new-feature <name> to start your first feature.`,
  ];
}
