import { BRAND } from '../brand.js';
import type { SkillSource } from '../config-schema.js';
import { projectSkillName } from '../skill-delivery.js';
import type { Found, Install } from './install.js';

/** The kit's skills in `.claude/skills/`, by path, whatever the user changed in them; none the kit never wrote. */
export function projectSkills({ lock, state, ownable }: Install): string[] {
  return [...lock.files]
    .filter(([file, { base }]) => base !== null && projectSkillName(file) !== undefined && ownable(file))
    .map(([file]) => file)
    .filter((file) => state(file)?.kind === 'file');
}

/**
 * INS-16: each kit skill that Claude Code has twice, from the project and from the installed plugin (ADR-0016). Where
 * the config takes the skills from the plugin, only a copy the user changed is left in the project.
 */
export function duplicateSkillFindings(files: readonly string[], source: SkillSource): Found[] {
  const fix =
    source === 'plugin'
      ? "delete this file, or keep it if you need your changes; the plugin's skill does not have them."
      : `run npx ${BRAND.npmName} init --skills plugin, which takes out the copies you did not change, or uninstall the plugin.`;
  return files.map((file) => {
    const skill = projectSkillName(file) ?? file;
    return {
      id: 'INS-16',
      severity: 'warn',
      file,
      line: null,
      problem: `Claude Code has this skill twice, as /${skill} and as /${BRAND.pluginName}:${skill} from the plugin.`,
      why: 'both descriptions take up context, and the two texts can differ.',
      fix,
    };
  });
}
