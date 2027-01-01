import type { Brand } from '../core/brand.js';
import { configPath } from '../core/config.js';
import type { SkillSource } from '../core/config-schema.js';
import type { Found, Install } from '../core/doctor/install.js';
import {
  duplicateSkillFindings,
  missingPluginFinding,
  olderPluginFindings,
  projectSkills,
} from '../core/doctor/skill-copies.js';
import { hasOffer } from '../core/plugin-offer.js';
import { skillsPluginId } from '../core/skill-delivery.js';
import type { ClaudePlugins } from './compose-install.js';
import type { Programs } from './doctor-programs.js';

/** What INS-16 asks this machine: which plugins Claude Code recorded, and whether `claude` is there at all. */
export interface SkillPlace {
  readonly programs: Programs;
  readonly installed: ClaudePlugins['installed'];
  /** Whether another marketplace has the kit's name, so that the kit's install commands could lead to its plugin. */
  readonly foreign?: boolean;
}

// Without Claude Code, as on most CI machines, nobody misses the plugin, and `--strict` must not fail there.
function hasClaude({ programs }: SkillPlace): boolean {
  const version = programs.version('claude');
  return typeof version === 'string' || version.without !== 'none';
}

/**
 * INS-16: Claude Code has a kit skill twice, or the plugin that should bring the skills is missing or too old.
 */
export function skillSourceFindings(
  source: SkillSource,
  install: Install,
  place: SkillPlace,
  brand: Brand,
): Found[] {
  const skills = projectSkills(install);
  // The record of the plugins is in the home folder, so it is not read where its answer could change nothing.
  if (source === 'local' && skills.length === 0) return [];
  const plugin = place.installed(skillsPluginId(brand));
  const config = configPath(brand);
  if (plugin === undefined) {
    const missed = source === 'plugin' && place.foreign !== true && hasClaude(place);
    return missed ? [missingPluginFinding(config, hasOffer(install.tree))] : [];
  }
  const older = source === 'plugin' ? olderPluginFindings(config, plugin, install.running) : [];
  return [...duplicateSkillFindings(skills, source, plugin.scope), ...older];
}
